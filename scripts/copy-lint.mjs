// Copy rules: no em dashes, and none of the private names Sam keeps off public pages.
// The denylist is base64 so the words themselves never appear in the repo.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DENY = Buffer.from('Y3Vkb3xvYnNlcnZhdG9yeXxscGN8Z3JpZHNpdGV8c2VycCBzY3JhcGVyfGNyYXdsc2NvcGV8Ym9vdGNhbXB8Y29ob3J0', 'base64').toString()
const deny = new RegExp(`\\b(${DENY})\\b`, 'i')
const EM_DASH = String.fromCharCode(0x2014)
const ROOTS = ['public', 'src', 'test', 'scripts', 'migrations', 'README.md', 'DECISIONS.md', 'DEPLOY.md']
const TEXT = /\.(html|css|js|mjs|ts|md|txt|xml|svg|json|jsonc)$/

const files = []
const walk = (p) => {
  let st
  try { st = statSync(p) } catch { return }
  if (st.isDirectory()) readdirSync(p).forEach((f) => walk(join(p, f)))
  else if (TEXT.test(p)) files.push(p)
}
ROOTS.forEach(walk)

let bad = 0
for (const f of files) {
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (line.includes(EM_DASH)) { console.error(`${f}:${i + 1}: em dash`); bad++ }
    if (deny.test(line)) { console.error(`${f}:${i + 1}: denylisted name`); bad++ }
  })
}
if (bad) process.exit(1)
console.log(`copy-lint: ${files.length} files clean`)
