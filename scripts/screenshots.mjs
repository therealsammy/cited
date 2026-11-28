// Visual review captures. Serves public/ locally, answers /api/* from
// scripts/fixtures.mjs (made-up data, no network), and saves PNGs to docs/screenshots/.
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { serve } from './static-server.mjs'
import * as fx from './fixtures.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')) }

const PORT = 8812
const OUT = process.env.SHOTS_DIR ?? 'docs/screenshots'
const SCALE = Number(process.env.SHOTS_SCALE ?? 1)
mkdirSync(OUT, { recursive: true })
const server = await serve(PORT)
const browser = await chromium.launch()
const shots = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true },
]
const base = `http://localhost:${PORT}`

async function mock(page, owner) {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/engines') return route.fulfill({ json: fx.engines })
    if (path === '/api/me') return route.fulfill({ json: { owner } })
    if (path === '/api/trackers') return route.fulfill({ json: { ...fx.trackers, owner } })
    if (path === '/api/try') { await new Promise((r) => setTimeout(r, 200)); return route.fulfill({ json: fx.tryResult }) }
    if (path.startsWith('/api/trackers/')) return route.fulfill({ json: { ...fx.tracker, owner } })
    return route.fulfill({ status: 404, json: { error: 'Nothing here.' } })
  })
}

const settle = async (page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(900)
  await page.evaluate(() => { scrollTo(0, 0); document.activeElement instanceof HTMLElement && document.activeElement.blur() })
  await page.waitForTimeout(200)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (overflow > 0) console.warn(`overflow ${overflow}px on ${page.url()}`)
}

try {
  for (const theme of ['dark', 'light']) {
    for (const s of shots) {
      const tag = `${theme}-${s.name}`
      const page = await browser.newPage({ viewport: s.viewport, deviceScaleFactor: SCALE, colorScheme: theme, isMobile: !!s.isMobile })
      await mock(page, false)
      await page.goto(base)
      await settle(page)
      await page.screenshot({ path: `${OUT}/${tag}-1-home.png`, fullPage: true })

      await page.fill('#try-domain', 'codewithsammy.com')
      await page.fill('#try-question', 'Who builds fast, well-crafted personal websites?')
      await page.click('[data-try-submit]')
      await page.waitForSelector('[data-try-results]:not([hidden])')
      await page.waitForTimeout(900)
      const box = await page.evaluate(() => {
        const r = document.querySelector('[data-try-results]')?.getBoundingClientRect()
        return r ? { y: r.top + scrollY, h: r.height } : { y: 0, h: 600 }
      })
      await page.evaluate(() => { document.activeElement instanceof HTMLElement && document.activeElement.blur(); scrollTo(0, 0) })
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${OUT}/${tag}-2-try.png`, clip: { x: 0, y: Math.max(0, box.y - 40), width: s.viewport.width, height: Math.min(box.h + 80, 1600) }, fullPage: true })
      await page.close()

      const p2 = await browser.newPage({ viewport: s.viewport, deviceScaleFactor: SCALE, colorScheme: theme, isMobile: !!s.isMobile })
      await mock(p2, true)
      await p2.goto(`${base}/?t=codewithsammy-com`)
      await p2.waitForSelector('[data-chart] svg')
      await settle(p2)
      await p2.locator('[data-cell="1:claude"]').dispatchEvent('click')
      // Hover the chart near the right edge to show the tooltip, without scrolling.
      await p2.evaluate(() => {
        const hit = document.querySelector('[data-hit]')
        if (!hit) return
        const r = hit.getBoundingClientRect()
        hit.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width * 0.86, clientY: r.top + r.height / 2, bubbles: true }))
      })
      await p2.evaluate(() => { scrollTo(0, 0); document.activeElement instanceof HTMLElement && document.activeElement.blur() })
      await p2.waitForTimeout(250)
      await p2.screenshot({ path: `${OUT}/${tag}-3-tracker.png`, fullPage: true })
      await p2.close()
    }
  }
  console.log(`screenshots: ${OUT}/`)
} finally {
  await browser.close()
  server.close()
}
