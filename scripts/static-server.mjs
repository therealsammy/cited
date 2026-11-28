// Minimal static server for public/ (screenshots only). The API is mocked by Playwright.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml' }

export function serve(port) {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname
    const file = normalize(join('public', path.endsWith('/') ? `${path}index.html` : path))
    if (!file.startsWith('public')) return res.writeHead(400).end()
    try {
      const body = await readFile(file)
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body)
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' }).end(await readFile('public/404.html'))
    }
  })
  return new Promise((resolve) => server.listen(port, () => resolve(server)))
}
