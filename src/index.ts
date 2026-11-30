import { handleApi, json } from './api'
import { runBatch } from './runner'
import { withSso } from './sso'

export const app = {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(request, env)
    return env.ASSETS?.fetch(request) ?? json({ error: 'Nothing here.' }, 404)
  },

  /** Every 30 minutes: ask the next batch of today's questions. Nothing to do once the day is covered. */
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      runBatch(env).then((r) => {
        if (r.ran) console.log(`cited: ${r.day} ran ${r.ran}, ok ${r.ok}, failed ${r.failed}${r.remaining ? ', more to do' : ''}`)
      }),
    )
  },
} satisfies ExportedHandler<Env>

/** Every request needs a Lattice sign-in, except the paths listed here (see src/sso.ts). */
export default withSso({ tool: 'cited', publicPaths: ['/robots.txt', '/favicon.svg', '/fonts/'] }, app)
