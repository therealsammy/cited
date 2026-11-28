import { env } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { dueJobs } from '../src/db'
import { runBatch } from '../src/runner'

const worker = (exports as unknown as { default: Fetcher }).default
const TOKEN = 'test-admin-token'
const call = (path: string, init: RequestInit & { owner?: boolean } = {}) => {
  const headers = new Headers(init.headers)
  if (init.owner) headers.set('authorization', `Bearer ${TOKEN}`)
  if (init.body) headers.set('content-type', 'application/json')
  return worker.fetch(new Request(`https://cited.test${path}`, { ...init, headers }))
}
const post = (path: string, data: unknown, owner = true) => call(path, { method: 'POST', body: JSON.stringify(data), owner })

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare('DELETE FROM runs'), env.DB.prepare('DELETE FROM questions'), env.DB.prepare('DELETE FROM trackers')])
})

describe('routes', () => {
  it('answers health and lists engines', async () => {
    expect(await (await call('/api/health')).json()).toEqual({ ok: true })
    const { engines } = (await (await call('/api/engines')).json()) as { engines: Array<{ id: string; enabled: boolean }> }
    expect(engines.map((e) => e.id)).toEqual(['workers-ai', 'gemini', 'claude', 'openai', 'perplexity'])
    expect(engines.find((e) => e.id === 'claude')?.enabled).toBe(false)
  })

  it('only the owner can create trackers', async () => {
    expect((await post('/api/trackers', { domain: 'example.com', questions: ['What is a good example site?'] }, false)).status).toBe(401)
    const wrong = await call('/api/trackers', { method: 'POST', body: '{}', headers: { authorization: 'Bearer nope-nope-nope' } })
    expect(wrong.status).toBe(401)
    expect(await (await call('/api/me', { owner: true })).json()).toEqual({ owner: true })
  })

  it('creates, shows, hides and deletes a tracker', async () => {
    const res = await post('/api/trackers', {
      domain: 'https://www.Example.com/', brands: ['Example'], questions: ['What is a good example site?'], engines: ['workers-ai', 'bogus'], public: false,
    })
    expect(res.status).toBe(201)
    const { slug } = (await res.json()) as { slug: string }
    expect(slug).toBe('example-com')

    // Private: invisible to visitors, visible to the owner.
    expect((await call(`/api/trackers/${slug}`)).status).toBe(404)
    expect(((await (await call('/api/trackers')).json()) as { trackers: unknown[] }).trackers).toHaveLength(0)
    const detail = (await (await call(`/api/trackers/${slug}`, { owner: true })).json()) as {
      tracker: { domain: string; engines: string[] }; questions: unknown[]; trend: { days: string[] }
    }
    expect(detail.tracker).toMatchObject({ domain: 'example.com', engines: ['workers-ai'] })
    expect(detail.questions).toHaveLength(1)
    expect(detail.trend.days).toHaveLength(30)

    // Make it public.
    expect((await call(`/api/trackers/${slug}`, { method: 'PATCH', body: JSON.stringify({ public: true }), owner: true })).status).toBe(200)
    expect((await call(`/api/trackers/${slug}`)).status).toBe(200)

    // Questions: add, cap, delete.
    const q = await post(`/api/trackers/${slug}/questions`, { question: 'Who explains example sites best?' })
    expect(q.status).toBe(201)
    expect((await post(`/api/trackers/${slug}/questions`, { question: 'short' })).status).toBe(400)
    const { id } = (await q.json()) as { id: number }
    expect((await call(`/api/trackers/${slug}/questions/${id}`, { method: 'DELETE', owner: true })).status).toBe(200)

    // Visitors cannot change anything, even on a public tracker.
    expect((await call(`/api/trackers/${slug}`, { method: 'DELETE' })).status).toBe(401)
    expect((await call(`/api/trackers/${slug}`, { method: 'DELETE', owner: true })).status).toBe(200)
    expect((await call(`/api/trackers/${slug}`, { owner: true })).status).toBe(404)
  })

  it('validates input', async () => {
    expect((await post('/api/trackers', { domain: 'localhost', questions: ['What is a good example site?'] })).status).toBe(400)
    expect((await post('/api/trackers', { domain: 'example.com', questions: [] })).status).toBe(400)
    expect((await post('/api/trackers', { domain: 'example.com', questions: Array(11).fill('What is a good example site?') })).status).toBe(400)
    expect((await call('/api/trackers', { method: 'POST', body: 'not json', owner: true })).status).toBe(400)
  })

  it('validates the public try box before any engine call', async () => {
    expect((await post('/api/try', { domain: 'nope', question: 'What is a good example site?' }, false)).status).toBe(400)
    expect((await post('/api/try', { domain: 'example.com', question: 'hi' }, false)).status).toBe(400)
    expect((await call('/api/try')).status).toBe(405)
  })
})

describe('daily runner', () => {
  it('asks each question once per engine per day, retries errors, and fills the trend', async () => {
    await post('/api/trackers', { domain: 'example.com', brands: ['Example'], questions: ['What is a good example site?', 'Where do I learn examples?'], public: true })
    let calls = 0
    const fakeAi = {
      run: async () => {
        calls++
        if (calls === 2) throw new Error('flaky')
        return { response: calls % 2 ? 'Go to example.com, it is great.' : 'Try other.org.' }
      },
    }
    const testEnv = { ...env, AI: fakeAi } as unknown as Env
    const now = new Date('2026-11-27T10:00:00Z')

    const first = await runBatch(testEnv, { now })
    expect(first).toMatchObject({ ran: 2, ok: 1, failed: 1 })
    expect(await dueJobs(env.DB, '2026-11-27', ['workers-ai'], 10)).toHaveLength(1)

    const second = await runBatch(testEnv, { now })
    expect(second).toMatchObject({ ran: 1, ok: 1 })
    expect((await runBatch(testEnv, { now })).ran).toBe(0)

    const { results } = await env.DB.prepare('SELECT status, attempts, cited, mentioned FROM runs ORDER BY question_id').all()
    expect(results).toHaveLength(2)
    expect(results.every((r) => r.status === 'ok')).toBe(true)
    expect(results.some((r) => r.attempts === 2)).toBe(true)

    // Engines without a key are never scheduled.
    expect(await dueJobs(env.DB, '2026-11-28', ['claude'], 10)).toHaveLength(0)
  })
})
