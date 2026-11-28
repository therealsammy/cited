// @ts-check
/** Cited front end: theme, owner sign-in, the try box, the tracker list and one tracker. No framework, no build step. */

const $ = (/** @type {string} */ sel, root = /** @type {ParentNode} */ (document)) => /** @type {HTMLElement} */ (root.querySelector(sel))
const $$ = (/** @type {string} */ sel, root = /** @type {ParentNode} */ (document)) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(sel)])

/* ---------- Theme ---------- */
const THEME_KEY = 'cws-theme'
const GROUND = { light: '#F3EFE6', dark: '#16181D' }
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches
const currentTheme = () => {
  const t = document.documentElement.dataset.theme
  return t === 'light' || t === 'dark' ? t : systemDark() ? 'dark' : 'light'
}
function showTheme() {
  const btn = $('[data-theme-toggle]')
  const theme = currentTheme()
  btn.dataset.current = theme
  btn.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`)
}
$('[data-theme-toggle]').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  try { localStorage.setItem(THEME_KEY, next) } catch { /* private mode: lasts until the tab closes */ }
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', GROUND[next]))
  showTheme()
  redrawChart()
})
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { showTheme(); redrawChart() })
showTheme()

/* ---------- Header shadow on scroll ---------- */
const header = $('[data-header]')
const onScroll = () => header.classList.toggle('is-scrolled', scrollY > 8)
addEventListener('scroll', onScroll, { passive: true })
onScroll()

/* ---------- Helpers ---------- */
const esc = (/** @type {unknown} */ v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
const pct = (/** @type {number | null | undefined} */ r) => (r == null ? '–' : `${Math.round(r * 100)}`)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtDay = (/** @type {string} */ d) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`
const ENGINE_ORDER = ['workers-ai', 'gemini', 'claude', 'openai', 'perplexity']
const engineColor = (/** @type {string} */ id) => `var(--eng-${ENGINE_ORDER.indexOf(id) + 1})`
/** Secondary encoding: the fifth engine's line is dashed, so it never relies on hue alone. */
const DASHED = new Set(['perplexity'])
const hostOf = (/** @type {string} */ u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
const isYou = (/** @type {string} */ host, /** @type {string} */ domain) => host === domain || host.endsWith(`.${domain}`)

/** Highlight the domain and brand names in an excerpt. Escapes first, then wraps matches. */
function highlight(/** @type {string} */ text, /** @type {string[]} */ terms) {
  const safe = esc(text)
  const list = terms.filter((t) => t && t.length >= 2).map((t) => esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!list.length) return safe
  return safe.replace(new RegExp(`(${list.join('|')})`, 'gi'), '<mark class="hl">$1</mark>')
}

function verdictMarks(/** @type {{ cited?: boolean | number, mentioned?: boolean | number, position?: number | null }} */ v) {
  const out = []
  if (v.cited) out.push(`<span class="mark is-cited">Cited${v.position ? ` #${v.position}` : ''}</span>`)
  if (v.mentioned) out.push('<span class="mark is-mentioned">Mentioned</span>')
  if (!v.cited && !v.mentioned) out.push('<span class="mark is-absent">Not there</span>')
  return out.join('')
}

function sourcesList(/** @type {Array<{url: string, title: string, host: string}>} */ sources, /** @type {string} */ domain) {
  if (!sources.length) return '<p class="empty-note">No sources on this answer.</p>'
  return `<ol class="sources">${sources.map((s) => {
    const host = s.host || hostOf(s.url)
    const you = isYou(host, domain)
    const href = /^https?:\/\//.test(s.url) ? s.url : '#'
    return `<li class="${you ? 'is-you' : ''}"><span><a href="${esc(href)}" rel="nofollow noopener" target="_blank">${esc(host || s.title)}</a>${you ? '<span class="you-tag">You</span>' : ''}</span></li>`
  }).join('')}</ol>`
}

let toastTimer = 0
function toast(/** @type {string} */ msg) {
  let el = $('.toast')
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el) }
  el.textContent = msg
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { el.hidden = true }, 3200)
}

/* ---------- API ---------- */
const TOKEN_KEY = 'cited-token'
let token = ''
try { token = localStorage.getItem(TOKEN_KEY) ?? '' } catch { /* no storage */ }
let isOwnerNow = false

/** @returns {Promise<any>} */
async function api(/** @type {string} */ path, /** @type {{ method?: string, body?: unknown }} */ opts = {}) {
  /** @type {Record<string, string>} */
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`/api/${path}`, { method: opts.method ?? 'GET', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
  let data = {}
  try { data = await res.json() } catch { /* not JSON */ }
  if (!res.ok) throw Object.assign(new Error(/** @type {any} */ (data).error ?? `Something went wrong (${res.status}).`), { status: res.status })
  return data
}

/* ---------- Owner sign-in ---------- */
const dialog = /** @type {HTMLDialogElement} */ ($('[data-signin-dialog]'))
const signinBtn = $('[data-signin]')
function showOwner() {
  signinBtn.dataset.owner = String(isOwnerNow)
  $('[data-signin-label]').textContent = isOwnerNow ? 'Signed in' : 'Owner'
  signinBtn.setAttribute('aria-label', isOwnerNow ? 'Owner: signed in' : 'Owner sign in')
  $('[data-signout]').hidden = !isOwnerNow
  $('[data-new-tracker]').hidden = !isOwnerNow
}
async function checkOwner() {
  if (!token) { isOwnerNow = false; return showOwner() }
  try { isOwnerNow = (await api('me')).owner === true } catch { isOwnerNow = false }
  showOwner()
}
signinBtn.addEventListener('click', () => {
  $('[data-signin-error]').textContent = ''
  dialog.showModal()
})
$('[data-signin-cancel]').addEventListener('click', () => dialog.close())
$('[data-signout]').addEventListener('click', () => {
  token = ''
  try { localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
  isOwnerNow = false
  showOwner()
  dialog.close()
  route()
})
$('[data-signin-form]').addEventListener('submit', async (e) => {
  e.preventDefault()
  const input = /** @type {HTMLInputElement} */ ($('#signin-token'))
  token = input.value.trim()
  await checkOwner()
  if (!isOwnerNow) {
    $('[data-signin-error]').textContent = "That token didn't work. Check the ADMIN_TOKEN secret on the Worker."
    return
  }
  try { localStorage.setItem(TOKEN_KEY, token) } catch { /* lasts for this tab */ }
  input.value = ''
  dialog.close()
  toast('Signed in. You can add and run trackers now.')
  route()
})

/* ---------- Engines ---------- */
/** @type {Array<{id: string, label: string, kind: string, cost: string, enabled: boolean, public: boolean}>} */
let engines = []
async function loadEngines() {
  try { engines = (await api('engines')).engines } catch { engines = [] }
  $('[data-engine-list]').innerHTML = `<p class="engine-list-title">Engines on this Worker</p>${engines.map((e) => `
    <div class="engine-row">
      <span class="swatch" style="--c: ${engineColor(e.id)}" aria-hidden="true"></span>
      <span class="engine-name">${esc(e.label)}</span>
      <span class="state ${e.enabled ? 'state-on' : 'state-off'}">${e.enabled ? (e.public ? 'Free' : 'On') : 'No key'}</span>
      <span class="engine-cost">${esc(e.cost)}</span>
    </div>`).join('')}`
  const pub = engines.filter((e) => e.public).map((e) => e.label)
  $('[data-try-engines]').textContent = pub.length ? `One free check on ${pub.join(' and ')}. Daily tracking is below.` : 'The free engine is off right now.'
  $('[data-engine-picks]').innerHTML = `<legend class="form-label">Engines</legend>${engines.map((e) => `
    <label class="engine-pick"><input type="checkbox" name="engine" value="${esc(e.id)}" ${e.enabled ? 'checked' : 'disabled'}>
      <span class="swatch" style="--c: ${engineColor(e.id)}" aria-hidden="true"></span><span>${esc(e.label)}</span></label>`).join('')}`
}

/* ---------- Try box ---------- */
const tryForm = /** @type {HTMLFormElement} */ ($('[data-try-form]'))
const tryDomain = /** @type {HTMLInputElement} */ ($('#try-domain'))
const tryQuestion = /** @type {HTMLInputElement} */ ($('#try-question'))
const tryLoading = $('[data-try-loading]')
const tryError = $('[data-try-error]')
const tryResults = $('[data-try-results]')

$$('[data-example-domain]').forEach((b) => b.addEventListener('click', () => {
  tryDomain.value = b.dataset.exampleDomain ?? ''
  tryQuestion.value = b.dataset.exampleQuestion ?? ''
  tryForm.requestSubmit()
}))

tryForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  const domain = tryDomain.value.trim()
  const question = tryQuestion.value.trim()
  tryError.hidden = true
  tryResults.hidden = true
  if (!domain || !question) {
    $('[data-try-error-text]').textContent = !domain ? 'Add your domain first, like example.com.' : 'Add a question, the way a person would ask it.'
    tryError.hidden = false
    ;(!domain ? tryDomain : tryQuestion).focus()
    return
  }
  const submit = /** @type {HTMLButtonElement} */ ($('[data-try-submit]'))
  submit.disabled = true
  $('[data-try-loading-text]').textContent = `“${question}”`
  tryLoading.hidden = false
  try {
    const data = await api('try', { method: 'POST', body: { domain, question } })
    renderTry(data)
  } catch (err) {
    $('[data-try-error-text]').textContent = err instanceof Error ? err.message : String(err)
    tryError.hidden = false
  } finally {
    tryLoading.hidden = true
    submit.disabled = false
  }
})

function renderTry(/** @type {any} */ data) {
  const terms = [data.domain, data.domain.split('.')[0]]
  tryResults.innerHTML = data.results.map((/** @type {any} */ r, /** @type {number} */ i) => `
    <article class="card answer reveal" style="--i: ${i}">
      <div class="answer-head">
        <h2 class="answer-engine"><span class="swatch" style="--c: ${engineColor(r.engine)}" aria-hidden="true"></span>${esc(r.label)}</h2>
        <div class="verdicts">${r.ok ? verdictMarks(r) : `<span class="mark is-error">No answer</span>`}</div>
      </div>
      ${r.ok ? `
      <div class="answer-body">
        <div>
          <span class="sub-label">${r.mentioned ? 'Where you come up' : 'What it said'}</span>
          <p class="excerpt">${highlight(r.excerpt, terms)}</p>
        </div>
        <div>
          <span class="sub-label">${r.kind === 'recall' ? 'Sites it named (from memory, no search)' : 'Sources it cited'}</span>
          ${sourcesList(r.sources, data.domain)}
        </div>
      </div>` : `<p class="error-text" style="margin-top: 14px">${esc(r.error)}</p>`}
    </article>`).join('') + `
    <div class="cta-strip">
      <p class="note" style="--tilt: -1deg">one answer is a coin toss. thirty is a trend.</p>
      <a class="btn btn-small" href="#trackers-title">See the daily trackers</a>
    </div>`
  tryResults.hidden = false
  tryResults.querySelector('h2')?.closest('article')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/* ---------- Tracker list ---------- */
async function loadTrackers() {
  const list = $('[data-tracker-list]')
  try {
    const { trackers } = await api('trackers')
    if (!trackers.length) {
      list.innerHTML = `<div class="trackers-empty">
        <p>${isOwnerNow ? 'No trackers yet. Start one with the button above: a domain, a few questions, and the engines to ask.' : 'No public trackers yet. Sam is still choosing which questions to watch.'}</p>
        <p class="note">check back tomorrow. that's sort of the point.</p></div>`
      return
    }
    list.innerHTML = trackers.map((/** @type {any} */ t, /** @type {number} */ i) => `
      <a class="card tracker-card reveal" style="--i: ${i}" href="/?t=${encodeURIComponent(t.slug)}" data-tracker-link="${esc(t.slug)}">
        <p class="eyebrow"><span class="part-code">T-${String(i + 1).padStart(2, '0')}</span>${t.is_public ? '' : '<span class="lock">Private</span>'}</p>
        <h3>${esc(t.domain)}</h3>
        <p class="tracker-card-meta"><span>${t.questions} question${t.questions === 1 ? '' : 's'}</span><span>${t.engines.length} engine${t.engines.length === 1 ? '' : 's'}</span><span>since ${fmtDay(t.created_at.slice(0, 10))}</span></p>
        <span class="legend" aria-label="Engines">${t.engines.map((/** @type {string} */ id) => `<span class="swatch swatch-line" style="--c: ${engineColor(id)}"></span>`).join('')}</span>
      </a>`).join('')
  } catch (err) {
    list.innerHTML = `<p class="trackers-empty">${esc(err instanceof Error ? err.message : err)}</p>`
  }
}

/* ---------- New tracker (owner) ---------- */
const newForm = /** @type {HTMLFormElement} */ ($('[data-new-form]'))
$('[data-new-tracker]').addEventListener('click', () => { newForm.hidden = false; /** @type {HTMLInputElement} */ ($('#nt-domain')).focus() })
$('[data-new-cancel]').addEventListener('click', () => { newForm.hidden = true })
newForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  const fd = new FormData(newForm)
  const body = {
    domain: String(fd.get('domain') ?? ''),
    brands: String(fd.get('brands') ?? ''),
    questions: String(fd.get('questions') ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
    engines: fd.getAll('engine').map(String),
    public: fd.get('public') === 'on',
  }
  $('[data-new-error]').textContent = ''
  try {
    const { slug } = await api('trackers', { method: 'POST', body })
    newForm.reset()
    newForm.hidden = true
    go(`/?t=${encodeURIComponent(slug)}`)
    toast('Tracker saved. Hit "Run today" to get the first answers now.')
  } catch (err) {
    $('[data-new-error]').textContent = err instanceof Error ? err.message : String(err)
  }
})

/* ---------- One tracker ---------- */
/** @type {any} */
let current = null
let metric = /** @type {'cited' | 'mentioned'} */ ('cited')

async function loadTracker(/** @type {string} */ slug) {
  const box = $('[data-tracker]')
  const errBox = $('[data-tracker-error]')
  errBox.hidden = true
  box.innerHTML = '<div class="card status-card"><p class="eyebrow"><span class="part-code">Loading</span><span>Fetching the line</span></p><div class="pulse-bar" aria-hidden="true"><span></span></div></div>'
  try {
    current = await api(`trackers/${encodeURIComponent(slug)}`)
    renderTracker()
  } catch (err) {
    box.innerHTML = ''
    $('[data-tracker-error-text]').textContent = err instanceof Error ? err.message : String(err)
    errBox.hidden = false
  }
}

function deltaLine(/** @type {number|null} */ now, /** @type {number|null} */ before, /** @type {string|null} */ prevDay) {
  if (now == null || before == null || !prevDay) return '<span class="stat-delta">No week-ago reading yet</span>'
  const d = Math.round((now - before) * 100)
  const cls = d > 0 ? 'is-up' : d < 0 ? 'is-down' : ''
  return `<span class="stat-delta ${cls}">${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} pts vs ${fmtDay(prevDay)}</span>`
}

function renderTracker() {
  const t = current.tracker
  const s = current.summary
  const owner = current.owner
  document.title = `${t.domain} | Cited`
  const terms = [t.domain, ...t.brands]
  const engineMap = Object.fromEntries(current.engines.map((/** @type {any} */ e) => [e.id, e]))
  const maxHost = Math.max(1, ...current.topHosts.map((/** @type {any} */ h) => h.count))

  $('[data-tracker]').innerHTML = `
    <a class="back-link" href="/" data-home><span aria-hidden="true">&larr;</span> All trackers</a>
    <header class="tracker-head">
      <p class="eyebrow"><span class="part-code">Tracker</span><span>${t.is_public ? 'Public' : 'Private'}</span><span>Since ${fmtDay(t.created_at.slice(0, 10))}</span></p>
      <h1>${esc(t.domain)}</h1>
      <p class="tracker-meta">
        <span>${current.questions.length} question${current.questions.length === 1 ? '' : 's'}, asked daily</span>
        ${t.brands.length ? `<span>Also counts: ${t.brands.map(esc).join(', ')}</span>` : ''}
        <span>Last reading: ${s.day ? fmtDay(s.day) : 'none yet'}</span>
      </p>
      ${owner ? `<div class="tracker-actions">
        <button class="btn btn-primary btn-small" type="button" data-run>Run today</button>
        <button class="btn btn-small" type="button" data-toggle-public>${t.is_public ? 'Make private' : 'Make public'}</button>
        <button class="btn btn-small btn-danger" type="button" data-delete>Delete</button>
      </div>` : ''}
    </header>

    <section class="stats" aria-label="Latest reading">
      <div class="stat"><span class="stat-label">Cited</span><span class="stat-value">${pct(s.citedRate)}${s.citedRate == null ? '' : '<small>%</small>'}</span>${deltaLine(s.citedRate, s.prevCitedRate, s.prevDay)}</div>
      <div class="stat"><span class="stat-label">Mentioned</span><span class="stat-value">${pct(s.mentionedRate)}${s.mentionedRate == null ? '' : '<small>%</small>'}</span>${deltaLine(s.mentionedRate, s.prevMentionedRate, s.prevDay)}</div>
      <div class="stat"><span class="stat-label">Answers read</span><span class="stat-value">${s.answers}</span><span class="stat-delta">${s.day ? `on ${fmtDay(s.day)}` : 'waiting for the first run'}</span></div>
      <div class="stat"><span class="stat-label">Engines</span><span class="stat-value">${current.engines.length}</span><span class="stat-delta">${current.engines.filter((/** @type {any} */ e) => e.enabled).length} with a key</span></div>
    </section>

    <section class="card chart-card" aria-labelledby="chart-title">
      <div class="chart-toolbar">
        <h2 class="chart-title" id="chart-title">Share of answers, by day</h2>
        <div class="segmented" role="group" aria-label="Measure">
          <button type="button" data-metric="cited" aria-pressed="${metric === 'cited'}">Cited</button>
          <button type="button" data-metric="mentioned" aria-pressed="${metric === 'mentioned'}">Mentioned</button>
        </div>
      </div>
      <ul class="legend" data-legend></ul>
      <div class="chart" data-chart></div>
      <details class="table-toggle"><summary>Show as a table</summary><div class="table-wrap" data-chart-table></div></details>
    </section>

    <section aria-labelledby="q-title">
      <div class="section-head">
        <div>
          <p class="eyebrow"><span class="part-code">Q</span><span>Latest answer per engine</span></p>
          <h2 id="q-title">Questions</h2>
        </div>
      </div>
      <div class="q-list">
        ${current.questions.map((/** @type {any} */ q) => `
        <div class="q" data-q="${q.id}">
          <div class="q-top">
            <p class="q-text">${esc(q.text)}</p>
            ${owner ? `<button class="q-remove" type="button" data-remove-q="${q.id}" aria-label="Remove question: ${esc(q.text)}">Remove</button>` : ''}
          </div>
          <div class="q-cells">
            ${t.engines.map((/** @type {string} */ id) => {
              const r = q.latest[id]
              const label = engineMap[id]?.label ?? id
              const inner = !r ? '<span class="mark is-absent">Not asked yet</span>' : r.status !== 'ok' ? '<span class="mark is-error">No answer</span>' : verdictMarks(r)
              return `<button class="q-cell" type="button" data-cell="${q.id}:${esc(id)}" aria-expanded="false" ${r && r.status === 'ok' ? '' : 'disabled'}>
                <span class="swatch" style="--c: ${engineColor(id)}" aria-hidden="true"></span><span class="q-cell-engine">${esc(label.split(' (')[0])}${r ? ` · ${fmtDay(r.day)}` : ''}</span>${inner}</button>`
            }).join('')}
          </div>
          <div class="q-detail" data-detail hidden></div>
        </div>`).join('')}
      </div>
      ${owner ? `<form class="add-q" data-add-q>
        <label class="visually-hidden" for="add-q-input">New question</label>
        <input class="input" id="add-q-input" name="question" type="text" maxlength="300" placeholder="Add a question people ask">
        <button class="btn" type="submit">Add question</button>
      </form>` : ''}
    </section>

    <section aria-labelledby="hosts-title">
      <div class="section-head">
        <div>
          <p class="eyebrow"><span class="part-code">S</span><span>Last 30 days, all engines</span></p>
          <h2 id="hosts-title">Who gets cited</h2>
        </div>
        <p class="section-sub">The sites these answers lean on. If it isn't you, it's them.</p>
      </div>
      ${current.topHosts.length ? `<div class="hosts">${current.topHosts.map((/** @type {any} */ h) => `
        <div class="host-row ${isYou(h.host, t.domain) ? 'is-you' : ''}">
          <span class="host">${esc(h.host)}</span>
          <span class="host-bar" aria-hidden="true"><span style="width: ${Math.max(4, (h.count / maxHost) * 100)}%"></span></span>
          <span class="num">${h.count}</span>
        </div>`).join('')}</div>` : '<p class="empty-note">No sources yet. They show up after the first run.</p>'}
    </section>`

  const terms0 = terms
  // Expand a cell to see the excerpt and sources.
  $$('[data-cell]').forEach((btn) => btn.addEventListener('click', () => {
    const [qid, eid] = (btn.dataset.cell ?? '').split(':')
    const qEl = /** @type {HTMLElement} */ (btn.closest('[data-q]'))
    const detail = $('[data-detail]', qEl)
    const open = btn.getAttribute('aria-expanded') === 'true'
    $$('[data-cell]', qEl).forEach((b) => b.setAttribute('aria-expanded', 'false'))
    if (open) { detail.hidden = true; return }
    const q = current.questions.find((/** @type {any} */ x) => String(x.id) === qid)
    const r = q?.latest[eid ?? '']
    if (!r) return
    btn.setAttribute('aria-expanded', 'true')
    detail.innerHTML = `
      <div><span class="sub-label">${esc(engineMap[eid ?? '']?.label ?? eid)}, ${fmtDay(r.day)}</span><p class="excerpt">${highlight(r.excerpt, terms0)}</p></div>
      <div><span class="sub-label">${engineMap[eid ?? '']?.kind === 'recall' ? 'Sites it named' : 'Sources it cited'}</span>${sourcesList(r.sources, t.domain)}</div>`
    detail.hidden = false
  }))

  $$('[data-metric]').forEach((b) => b.addEventListener('click', () => {
    metric = /** @type {any} */ (b.dataset.metric)
    $$('[data-metric]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
    redrawChart()
  }))

  if (owner) wireOwner(t)
  redrawChart()
}

function wireOwner(/** @type {any} */ t) {
  const slug = encodeURIComponent(t.slug)
  $('[data-run]').addEventListener('click', async (e) => {
    const btn = /** @type {HTMLButtonElement} */ (e.currentTarget)
    btn.disabled = true
    btn.textContent = 'Asking…'
    try {
      const r = await api(`trackers/${slug}/run`, { method: 'POST' })
      toast(r.ran ? `Asked ${r.ran}: ${r.ok} answered${r.failed ? `, ${r.failed} failed` : ''}${r.remaining ? '. More to go, press again.' : '.'}` : 'Nothing left to ask today. Come back tomorrow.')
      await loadTracker(t.slug)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err))
      btn.disabled = false
      btn.textContent = 'Run today'
    }
  })
  $('[data-toggle-public]').addEventListener('click', async () => {
    try { await api(`trackers/${slug}`, { method: 'PATCH', body: { public: !t.is_public } }); await loadTracker(t.slug) } catch (err) { toast(String(err instanceof Error ? err.message : err)) }
  })
  $('[data-delete]').addEventListener('click', async (e) => {
    const btn = /** @type {HTMLButtonElement} */ (e.currentTarget)
    // Two-step delete instead of a browser confirm dialog.
    if (btn.dataset.armed !== 'true') {
      btn.dataset.armed = 'true'
      btn.textContent = 'Really delete? Press again'
      setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Delete' }, 4000)
      return
    }
    try { await api(`trackers/${slug}`, { method: 'DELETE' }); toast(`Deleted ${t.domain}.`); go('/') } catch (err) { toast(String(err instanceof Error ? err.message : err)) }
  })
  $$('[data-remove-q]').forEach((b) => b.addEventListener('click', async () => {
    try { await api(`trackers/${slug}/questions/${b.dataset.removeQ}`, { method: 'DELETE' }); await loadTracker(t.slug) } catch (err) { toast(String(err instanceof Error ? err.message : err)) }
  }))
  $('[data-add-q]').addEventListener('submit', async (e) => {
    e.preventDefault()
    const input = /** @type {HTMLInputElement} */ ($('#add-q-input'))
    try { await api(`trackers/${slug}/questions`, { method: 'POST', body: { question: input.value } }); await loadTracker(t.slug) } catch (err) { toast(String(err instanceof Error ? err.message : err)) }
  })
}

/* ---------- Chart ---------- */
const SVGNS = 'http://www.w3.org/2000/svg'

function redrawChart() {
  if (!current) return
  const host = $('[data-chart]')
  if (!host) return
  const { days, byEngine } = current.trend
  const series = current.tracker.engines
    .filter((/** @type {string} */ id) => byEngine[id])
    .map((/** @type {string} */ id) => ({
      id,
      label: current.engines.find((/** @type {any} */ e) => e.id === id)?.label ?? id,
      color: engineColor(id),
      values: byEngine[id].map((/** @type {any} */ d) => (d && d.answers ? d[metric] / d.answers : null)),
      raw: byEngine[id],
    }))

  // Legend: always, so identity never rests on colour alone.
  $('[data-legend]').innerHTML = series.map((/** @type {any} */ s) => `<li><span class="swatch swatch-line${DASHED.has(s.id) ? ' is-dashed' : ''}" style="--c: ${s.color}" aria-hidden="true"></span>${esc(s.label)}</li>`).join('')

  // Table view.
  const rows = days.map((/** @type {string} */ d, /** @type {number} */ i) => ({ d, i })).filter((/** @type {any} */ r) => series.some((/** @type {any} */ s) => s.values[r.i] != null)).reverse()
  $('[data-chart-table]').innerHTML = rows.length ? `<table><thead><tr><th>Day</th>${series.map((/** @type {any} */ s) => `<th>${esc(s.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((/** @type {any} */ r) =>
    `<tr><td class="num">${fmtDay(r.d)}</td>${series.map((/** @type {any} */ s) => { const raw = s.raw[r.i]; return `<td class="num">${raw ? `${pct(s.values[r.i])}% <span class="muted small">(${raw[metric]} of ${raw.answers})</span>` : '–'}</td>` }).join('')}</tr>`).join('')}</tbody></table>` : '<p class="empty-note">No readings yet.</p>'

  if (!series.some((/** @type {any} */ s) => s.values.some((/** @type {any} */ v) => v != null))) {
    host.innerHTML = `<div class="chart-empty"><div><p>No readings yet. The first ones land within half an hour of the day starting (UTC).</p><p class="note">a line needs at least one dot</p></div></div>`
    return
  }

  const W = Math.max(300, host.clientWidth)
  const narrow = W < 560
  const H = narrow ? 240 : 300
  const endLabels = !narrow && series.length <= 4
  const M = { top: 12, right: endLabels ? 132 : 14, bottom: 30, left: 40 }
  const iw = W - M.left - M.right
  const ih = H - M.top - M.bottom
  // Start the axis at the first reading (but show at least a week), so a new tracker isn't mostly empty space.
  const firstIdx = Math.min(...series.map((/** @type {any} */ s) => s.values.findIndex((/** @type {any} */ v) => v != null)).filter((/** @type {number} */ i) => i >= 0))
  const from = Math.max(0, Math.min(firstIdx, days.length - 7))
  const span = days.length - 1 - from
  const x = (/** @type {number} */ i) => M.left + ((i - from) / span) * iw
  const y = (/** @type {number} */ v) => M.top + (1 - v) * ih

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(metric === 'cited' ? 'Share of answers citing the site' : 'Share of answers mentioning the site')}, by engine, last 30 days">`
  svg += '<g class="grid">'
  for (const v of [0, 0.25, 0.5, 0.75, 1]) svg += `<line x1="${M.left}" x2="${M.left + iw}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'baseline' : ''}"/>`
  svg += '</g><g class="axis">'
  for (const v of [0, 0.5, 1]) svg += `<text x="${M.left - 8}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`
  const step = Math.max(1, Math.ceil((span + 1) / (narrow ? 3 : 5)))
  for (let i = days.length - 1; i >= from; i -= step) svg += `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === days.length - 1 ? 'end' : 'middle'}">${fmtDay(days[i])}</text>`
  svg += '</g>'

  /** @type {Array<{y: number, label: string, color: string}>} */
  const ends = []
  for (const s of series) {
    let d = ''
    let pen = false
    s.values.forEach((/** @type {number|null} */ v, /** @type {number} */ i) => {
      if (v == null || i < from) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    svg += `<g class="series" style="color: ${s.color}"><path d="${d}" stroke="currentColor"${DASHED.has(s.id) ? ' stroke-dasharray="7 5"' : ''}/>`
    s.values.forEach((/** @type {number|null} */ v, /** @type {number} */ i) => {
      if (v != null && i >= from) svg += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" fill="currentColor"/>`
    })
    svg += '</g>'
    const last = s.values.findLastIndex((/** @type {number|null} */ v) => v != null)
    if (last >= 0) ends.push({ y: y(s.values[last]), label: `${s.label.split(' (')[0]} ${pct(s.values[last])}%`, color: s.color })
  }
  if (endLabels) {
    ends.sort((a, b) => a.y - b.y)
    for (let i = 1; i < ends.length; i++) { const prev = ends[i - 1]; const cur = ends[i]; if (prev && cur && cur.y - prev.y < 16) cur.y = prev.y + 16 }
    for (const e of ends) svg += `<text class="end-label" x="${M.left + iw + 12}" y="${e.y + 4}">${esc(e.label)}</text>`
  }
  svg += `<line class="crosshair" data-crosshair x1="0" x2="0" y1="${M.top}" y2="${M.top + ih}" visibility="hidden"/>`
  svg += `<rect class="hit" data-hit x="${M.left}" y="${M.top}" width="${iw}" height="${ih}"/></svg>`
  host.innerHTML = `${svg}<div class="tooltip" data-tooltip hidden></div>`

  // Hover: snap to the nearest day, show every engine for that day.
  const hit = $('[data-hit]', host)
  const cross = $('[data-crosshair]', host)
  const tip = $('[data-tooltip]', host)
  const show = (/** @type {number} */ clientX) => {
    const box = hit.getBoundingClientRect()
    const scale = W / host.getBoundingClientRect().width
    const px = (clientX - box.left) * scale
    const i = Math.max(from, Math.min(days.length - 1, from + Math.round((px / iw) * span)))
    cross.setAttribute('x1', String(x(i)))
    cross.setAttribute('x2', String(x(i)))
    cross.setAttribute('visibility', 'visible')
    tip.innerHTML = `<p class="tooltip-day">${fmtDay(days[i])}</p>${series.map((/** @type {any} */ s) => {
      const raw = s.raw[i]
      return `<div class="tooltip-row"><span class="swatch swatch-line${DASHED.has(s.id) ? ' is-dashed' : ''}" style="--c: ${s.color}"></span><span>${esc(s.label.split(' (')[0])}</span><b>${raw ? `${pct(s.values[i])}%` : '–'}</b></div>`
    }).join('')}`
    tip.hidden = false
    const left = x(i) / scale
    const tw = tip.offsetWidth
    const hostW = host.getBoundingClientRect().width
    tip.style.left = `${Math.min(Math.max(0, left + 14 + tw > hostW ? left - tw - 14 : left + 14), hostW - tw)}px`
    tip.style.top = `${M.top / scale}px`
  }
  const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true }
  hit.addEventListener('pointermove', (e) => show(e.clientX))
  hit.addEventListener('pointerdown', (e) => show(e.clientX))
  hit.addEventListener('pointerleave', hide)
}

let resizeTimer = 0
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = window.setTimeout(redrawChart, 120) })

/* ---------- Routing ---------- */
function go(/** @type {string} */ path) {
  history.pushState(null, '', path)
  route()
  scrollTo(0, 0)
}
function route() {
  const slug = new URLSearchParams(location.search).get('t')
  $('[data-view="home"]').hidden = Boolean(slug)
  $('[data-view="tracker"]').hidden = !slug
  if (slug) {
    loadTracker(slug)
  } else {
    current = null
    document.title = 'Cited: do AI answers mention you?'
    loadTrackers()
  }
}
document.addEventListener('click', (e) => {
  const a = /** @type {HTMLElement} */ (e.target)?.closest?.('a[data-home], a[data-tracker-link]')
  if (!a || !(a instanceof HTMLAnchorElement) || e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  go(a.getAttribute('href') ?? '/')
})
addEventListener('popstate', route)

await checkOwner()
await loadEngines()
route()
