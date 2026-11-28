// Copies the latin woff2 files the page uses from @fontsource into public/fonts.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const FILES = [
  ['@fontsource/barlow', 'barlow-latin-400-normal.woff2'],
  ['@fontsource/barlow', 'barlow-latin-500-normal.woff2'],
  ['@fontsource/barlow', 'barlow-latin-600-normal.woff2'],
  ['@fontsource/barlow-condensed', 'barlow-condensed-latin-600-normal.woff2'],
  ['@fontsource/barlow-condensed', 'barlow-condensed-latin-700-normal.woff2'],
  ['@fontsource/architects-daughter', 'architects-daughter-latin-400-normal.woff2'],
]
mkdirSync('public/fonts', { recursive: true })
for (const [pkg, file] of FILES) {
  const root = dirname(require.resolve(`${pkg}/package.json`))
  copyFileSync(join(root, 'files', file), join('public/fonts', file))
  console.log(`fonts: ${file}`)
}
