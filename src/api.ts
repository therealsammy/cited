import { isOwner } from './auth'
import * as db from './db'
import { InputError, normalizeDomain } from './domain'
import { ENGINES, enabledEngineIds, engineById, publicEngineIds } from './engines'
import { EngineError } from './engines/types'
import { judge } from './match'
import { allow } from './ratelimit'
import { runBatch } from './runner'
import { ssoUser } from './sso'

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
}

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra },
  })
}

const NOT_FOUND = () => json({ error: "No tracker by that name. It may be private, or it never existed." }, 404)
const OWNER_ONLY = () => json({ error: 'Only the owner can do that. Sign in with your token first.' }, 401)
const TREND_DAYS = 30

/* ---------- Input ---------- */

async function body(request: Request): Promise<Record<string, unknown>> {
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) throw new InputError('Send JSON.')
  const text = await request.text()
  if (text.length > 20_000) throw new InputError('That is a lot of text. Keep it shorter.')
  try {
    const v: unknown = JSON.parse(text)
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
  } catch { /* fall through */ }
  throw new InputError("That JSON didn't parse.")
}

export function cleanQuestion(raw: unknown): string {
  const q = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (q.length < 8) throw new InputError('Write the question the way a person would ask it, at least a few words.')
  if (q.length > 300) throw new InputError('Keep each question under 300 characters.')
  return q
}

function cleanBrands(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : []
  const out = [...new Set(list.map((b) => String(b).replace(/\s+/g, ' ').trim()).filter((b) => b.length >= 2))]
  if (out.length > 5) throw new InputError('Five brand names is plenty.')
  if (out.some((b) => b.length > 60)) throw new InputError('Keep brand names under 60 characters.')
  return out
}

function cleanEngines(raw: unknown, env: Env): string[] {
  const asked = Array.isArray(raw) ? raw.map(String) : enabledEngineIds(env)
  const known = asked.filter((id) => engineById(id))
  if (!known.length) throw new InputError('Pick at least one engine.')
  return ENGINES.map((e) => e.id).filter((id) => known.includes(id))
}

function slugFor(domain: string): string {
  return domain.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
}

const daysBack = (n: number, from = new Date()) => {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()))
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

/* ---------- Handlers ---------- */

function engineList(env: Env) {
  const pub = new Set(publicEngineIds(env))
  return ENGINES.map((e) => ({ id: e.id, label: e.label, kind: e.kind, cost: e.cost, enabled: e.enabled(env), public: pub.has(e.id) }))
}

async function trackerDetail(env: Env, tracker: db.TrackerRow, owner: boolean) {
  const since = daysBack(TREND_DAYS - 1)
  const [questions, stats, latest, topHosts] = await Promise.all([
    db.listQuestions(env.DB, tracker.id),
    db.dailyStats(env.DB, tracker.id, since),
    db.latestRuns(env.DB, tracker.id),
    db.topSourceHosts(env.DB, tracker.id, since),
  ])
  const days = Array.from({ length: TREND_DAYS }, (_, i) => daysBack(TREND_DAYS - 1 - i))
  const byEngine: Record<string, Array<{ answers: number; mentioned: number; cited: number } | null>> = {}
  for (const id of tracker.engines) byEngine[id] = days.map(() => null)
  const overall = days.map(() => ({ answers: 0, mentioned: 0, cited: 0 }))
  for (const s of stats) {
    const i = days.indexOf(s.day)
    if (i < 0) continue
    const row = { answers: s.answers, mentioned: s.mentioned, cited: s.cited }
    if (byEngine[s.engine]) byEngine[s.engine]![i] = row
    const o = overall[i]!
    o.answers += s.answers
    o.mentioned += s.mentioned
    o.cited += s.cited
  }
  const lastIdx = overall.findLastIndex((o) => o.answers > 0)
  const prevIdx = lastIdx >= 7 ? overall.slice(0, lastIdx - 6).findLastIndex((o) => o.answers > 0) : -1
  const rate = (o: { answers: number; mentioned: number; cited: number } | undefined, k: 'mentioned' | 'cited') =>
    o && o.answers ? o[k] / o.answers : null

  return {
    owner,
    tracker: { slug: tracker.slug, domain: tracker.domain, brands: tracker.brands, engines: tracker.engines, is_public: tracker.is_public, created_at: tracker.created_at },
    engines: engineList(env).filter((e) => tracker.engines.includes(e.id)),
    questions: questions.map((q) => ({
      id: q.id,
      text: q.text,
      latest: Object.fromEntries(
        latest.filter((r) => r.question_id === q.id).map((r) => [r.engine, { ...r, sources: r.sources.slice(0, 6) }]),
      ),
    })),
    trend: { days, overall, byEngine },
    summary: {
      day: lastIdx >= 0 ? days[lastIdx] : null,
      answers: overall[lastIdx]?.answers ?? 0,
      citedRate: rate(overall[lastIdx], 'cited'),
      mentionedRate: rate(overall[lastIdx], 'mentioned'),
      prevDay: prevIdx >= 0 ? days[prevIdx] : null,
      prevCitedRate: rate(overall[prevIdx], 'cited'),
      prevMentionedRate: rate(overall[prevIdx], 'mentioned'),
    },
    topHosts,
  }
}

async function handleTry(request: Request, env: Env): Promise<Response> {
  const input = await body(request)
  const domain = normalizeDomain(String(input.domain ?? ''))
  const question = cleanQuestion(input.question)
  const brands = cleanBrands(input.brands)
  const engines = publicEngineIds(env)
  if (!engines.length) return json({ error: 'The free engine is switched off right now. Try again later.' }, 503)

  const visitor = ssoUser(request) ?? request.headers.get('cf-connecting-ip') ?? 'local'
  if (!(await allow(env.RATE_LIMITER, `try:${visitor}`))) {
    return json({ error: "That's a lot of questions in a minute. Give it a few seconds." }, 429, { 'retry-after': '30' })
  }

  const ctx = { env, fetch: fetch.bind(globalThis) }
  const results = await Promise.all(
    engines.map(async (id) => {
      const engine = engineById(id)!
      try {
        const answer = await engine.ask(question, ctx)
        const v = judge(answer, domain, brands)
        return { engine: id, label: engine.label, kind: engine.kind, ok: true, ...v, sources: v.sources.slice(0, 6) }
      } catch (err) {
        console.error('try failed', id, err instanceof Error ? err.message : String(err))
        return { engine: id, label: engine.label, kind: engine.kind, ok: false, error: err instanceof EngineError ? err.message : 'No answer this time.' }
      }
    }),
  )
  return json({ domain, question, results })
}

/* ---------- Router ---------- */

export async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean)
  const method = request.method
  try {
    if (parts[0] === 'health' && parts.length === 1) return json({ ok: true })
    if (parts[0] === 'engines' && parts.length === 1) return json({ engines: engineList(env) })
    if (parts[0] === 'try' && parts.length === 1) {
      if (method !== 'POST') return json({ error: 'POST only.' }, 405, { allow: 'POST' })
      return await handleTry(request, env)
    }
    if (parts[0] === 'me' && parts.length === 1) return json({ owner: await isOwner(request, env) })

    if (parts[0] !== 'trackers') return json({ error: 'Nothing here.' }, 404)
    const owner = await isOwner(request, env)

    // /api/trackers
    if (parts.length === 1) {
      if (method === 'GET') return json({ owner, trackers: await db.listTrackers(env.DB, owner) })
      if (method !== 'POST') return json({ error: 'GET or POST.' }, 405, { allow: 'GET, POST' })
      if (!owner) return OWNER_ONLY()
      const input = await body(request)
      const domain = normalizeDomain(String(input.domain ?? ''))
      const questions = (Array.isArray(input.questions) ? input.questions : []).map(cleanQuestion)
      if (!questions.length) throw new InputError('Add at least one question.')
      if (questions.length > db.MAX_QUESTIONS) throw new InputError(`Up to ${db.MAX_QUESTIONS} questions per tracker.`)
      if ((await db.countTrackers(env.DB)) >= db.MAX_TRACKERS) throw new InputError(`That's ${db.MAX_TRACKERS} trackers already. Delete one first.`)
      let slug = slugFor(domain)
      for (let n = 2; await db.getTracker(env.DB, slug); n++) slug = `${slugFor(domain)}-${n}`
      await db.createTracker(env.DB, {
        slug, domain, brands: cleanBrands(input.brands), engines: cleanEngines(input.engines, env), isPublic: input.public === true, questions,
      })
      return json({ slug }, 201)
    }

    const tracker = await db.getTracker(env.DB, decodeURIComponent(parts[1] ?? ''))
    if (!tracker || (!tracker.is_public && !owner)) return NOT_FOUND()

    // /api/trackers/:slug
    if (parts.length === 2) {
      if (method === 'GET') return json(await trackerDetail(env, tracker, owner))
      if (!owner) return OWNER_ONLY()
      if (method === 'PATCH') {
        const input = await body(request)
        await db.updateTracker(env.DB, tracker.id, {
          brands: input.brands !== undefined ? cleanBrands(input.brands) : undefined,
          engines: input.engines !== undefined ? cleanEngines(input.engines, env) : undefined,
          isPublic: typeof input.public === 'boolean' ? input.public : undefined,
        })
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        await db.deleteTracker(env.DB, tracker.id)
        return json({ ok: true })
      }
      return json({ error: 'GET, PATCH or DELETE.' }, 405, { allow: 'GET, PATCH, DELETE' })
    }

    if (!owner) return method === 'GET' ? json({ error: 'Nothing here.' }, 404) : OWNER_ONLY()

    // /api/trackers/:slug/run
    if (parts[2] === 'run' && parts.length === 3) {
      if (method !== 'POST') return json({ error: 'POST only.' }, 405, { allow: 'POST' })
      const result = await runBatch(env, { trackerId: tracker.id })
      return json(result)
    }

    // /api/trackers/:slug/questions[/:id]
    if (parts[2] === 'questions') {
      if (parts.length === 3 && method === 'POST') {
        const input = await body(request)
        const existing = await db.listQuestions(env.DB, tracker.id)
        if (existing.length >= db.MAX_QUESTIONS) throw new InputError(`Up to ${db.MAX_QUESTIONS} questions per tracker.`)
        const id = await db.addQuestion(env.DB, tracker.id, cleanQuestion(input.question))
        return json({ id }, 201)
      }
      if (parts.length === 4 && method === 'DELETE') {
        const removed = await db.deleteQuestion(env.DB, tracker.id, Number(parts[3]))
        return removed ? json({ ok: true }) : json({ error: 'No such question.' }, 404)
      }
    }
    return json({ error: 'Nothing here.' }, 404)
  } catch (err) {
    if (err instanceof InputError) return json({ error: err.message }, 400)
    console.error('api failed', err instanceof Error ? err.message : String(err))
    return json({ error: 'Something broke on my side. Try again, and if it keeps happening, it is my fault, not yours.' }, 500)
  }
}

