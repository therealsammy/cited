import type { Source } from './engines/types'
import type { Verdict } from './match'

export interface TrackerRow {
  id: number
  slug: string
  domain: string
  brands: string[]
  engines: string[]
  is_public: boolean
  created_at: string
}

interface RawTracker { id: number; slug: string; domain: string; brands: string; engines: string; is_public: number; created_at: string }

const parseList = (s: string): string[] => {
  try {
    const v: unknown = JSON.parse(s)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
const toTracker = (r: RawTracker): TrackerRow => ({ ...r, brands: parseList(r.brands), engines: parseList(r.engines), is_public: r.is_public === 1 })

export const MAX_QUESTIONS = 10
export const MAX_TRACKERS = 20

export async function listTrackers(db: D1Database, includePrivate: boolean): Promise<Array<TrackerRow & { questions: number }>> {
  const { results } = await db
    .prepare(`SELECT t.*, (SELECT COUNT(*) FROM questions q WHERE q.tracker_id = t.id) AS questions
              FROM trackers t ${includePrivate ? '' : 'WHERE t.is_public = 1'} ORDER BY t.created_at DESC`)
    .all<RawTracker & { questions: number }>()
  return results.map((r) => ({ ...toTracker(r), questions: r.questions }))
}

export async function getTracker(db: D1Database, slug: string): Promise<TrackerRow | null> {
  const r = await db.prepare('SELECT * FROM trackers WHERE slug = ?').bind(slug).first<RawTracker>()
  return r ? toTracker(r) : null
}

export async function countTrackers(db: D1Database): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM trackers').first<number>('n')) ?? 0
}

export async function createTracker(
  db: D1Database,
  t: { slug: string; domain: string; brands: string[]; engines: string[]; isPublic: boolean; questions: string[] },
): Promise<void> {
  const row = await db
    .prepare('INSERT INTO trackers (slug, domain, brands, engines, is_public) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(t.slug, t.domain, JSON.stringify(t.brands), JSON.stringify(t.engines), t.isPublic ? 1 : 0)
    .first<{ id: number }>()
  if (!row) throw new Error('insert failed')
  if (t.questions.length) {
    await db.batch(t.questions.map((q) => db.prepare('INSERT INTO questions (tracker_id, text) VALUES (?, ?)').bind(row.id, q)))
  }
}

export async function updateTracker(db: D1Database, id: number, patch: { brands?: string[]; engines?: string[]; isPublic?: boolean }): Promise<void> {
  const sets: string[] = []
  const args: unknown[] = []
  if (patch.brands) sets.push('brands = ?'), args.push(JSON.stringify(patch.brands))
  if (patch.engines) sets.push('engines = ?'), args.push(JSON.stringify(patch.engines))
  if (patch.isPublic !== undefined) sets.push('is_public = ?'), args.push(patch.isPublic ? 1 : 0)
  if (!sets.length) return
  await db.prepare(`UPDATE trackers SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run()
}

/** D1 does not enforce foreign keys by default, so children go first. */
export async function deleteTracker(db: D1Database, id: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM runs WHERE tracker_id = ?').bind(id),
    db.prepare('DELETE FROM questions WHERE tracker_id = ?').bind(id),
    db.prepare('DELETE FROM trackers WHERE id = ?').bind(id),
  ])
}

export async function listQuestions(db: D1Database, trackerId: number): Promise<Array<{ id: number; text: string }>> {
  const { results } = await db.prepare('SELECT id, text FROM questions WHERE tracker_id = ? ORDER BY id').bind(trackerId).all<{ id: number; text: string }>()
  return results
}

export async function addQuestion(db: D1Database, trackerId: number, text: string): Promise<number> {
  const row = await db.prepare('INSERT INTO questions (tracker_id, text) VALUES (?, ?) RETURNING id').bind(trackerId, text).first<{ id: number }>()
  return row?.id ?? 0
}

export async function deleteQuestion(db: D1Database, trackerId: number, questionId: number): Promise<boolean> {
  const res = await db.batch([
    db.prepare('DELETE FROM runs WHERE question_id = ? AND tracker_id = ?').bind(questionId, trackerId),
    db.prepare('DELETE FROM questions WHERE id = ? AND tracker_id = ?').bind(questionId, trackerId),
  ])
  return (res[1]?.meta.changes ?? 0) > 0
}

export interface Job { trackerId: number; questionId: number; question: string; domain: string; brands: string[]; engine: string }

/**
 * (question, engine) pairs still owed an answer for `day`: no successful run
 * yet and fewer than 3 attempts. Only engines in `engines` (the ones with keys).
 */
export async function dueJobs(db: D1Database, day: string, engines: string[], limit: number, trackerId?: number): Promise<Job[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id AS trackerId, q.id AS questionId, q.text AS question, t.domain, t.brands, e.value AS engine
       FROM questions q
       JOIN trackers t ON t.id = q.tracker_id
       JOIN json_each(t.engines) e
       WHERE e.value IN (SELECT value FROM json_each(?2))
         AND (?4 IS NULL OR t.id = ?4)
         AND NOT EXISTS (
           SELECT 1 FROM runs r WHERE r.question_id = q.id AND r.engine = e.value AND r.day = ?1
             AND (r.status = 'ok' OR r.attempts >= 3))
       ORDER BY t.id, q.id, e.key
       LIMIT ?3`,
    )
    .bind(day, JSON.stringify(engines), limit, trackerId ?? null)
    .all<Omit<Job, 'brands'> & { brands: string }>()
  return results.map((r) => ({ ...r, brands: parseList(r.brands) }))
}

export async function saveRun(db: D1Database, job: Job, day: string, result: { verdict: Verdict } | { error: string }): Promise<void> {
  const ok = 'verdict' in result
  const v = ok ? result.verdict : null
  await db
    .prepare(
      `INSERT INTO runs (tracker_id, question_id, engine, day, status, mentioned, cited, position, sources, excerpt, error)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
       ON CONFLICT (question_id, engine, day) DO UPDATE SET
         status = excluded.status, attempts = runs.attempts + 1, mentioned = excluded.mentioned, cited = excluded.cited,
         position = excluded.position, sources = excluded.sources, excerpt = excluded.excerpt, error = excluded.error,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE runs.status <> 'ok'`,
    )
    .bind(
      job.trackerId, job.questionId, job.engine, day, ok ? 'ok' : 'error',
      v?.mentioned ? 1 : 0, v?.cited ? 1 : 0, v?.position ?? null,
      JSON.stringify(v?.sources ?? []), v?.excerpt ?? '', ok ? null : result.error.slice(0, 300),
    )
    .run()
}

export interface DayEngineStat { day: string; engine: string; answers: number; mentioned: number; cited: number }

export async function dailyStats(db: D1Database, trackerId: number, since: string): Promise<DayEngineStat[]> {
  const { results } = await db
    .prepare(
      `SELECT day, engine, COUNT(*) AS answers, SUM(mentioned) AS mentioned, SUM(cited) AS cited
       FROM runs WHERE tracker_id = ? AND day >= ? AND status = 'ok' GROUP BY day, engine ORDER BY day`,
    )
    .bind(trackerId, since)
    .all<DayEngineStat>()
  return results
}

export interface LatestRun {
  question_id: number; engine: string; day: string; status: string; mentioned: number; cited: number
  position: number | null; sources: Source[]; excerpt: string; error: string | null
}

/** The most recent run for each question and engine. */
export async function latestRuns(db: D1Database, trackerId: number): Promise<LatestRun[]> {
  const { results } = await db
    .prepare(
      `SELECT r.question_id, r.engine, r.day, r.status, r.mentioned, r.cited, r.position, r.sources, r.excerpt, r.error
       FROM runs r
       JOIN (SELECT question_id, engine, MAX(day) AS day FROM runs WHERE tracker_id = ?1 GROUP BY question_id, engine) m
         ON m.question_id = r.question_id AND m.engine = r.engine AND m.day = r.day
       WHERE r.tracker_id = ?1`,
    )
    .bind(trackerId)
    .all<Omit<LatestRun, 'sources'> & { sources: string }>()
  return results.map((r) => {
    let sources: Source[] = []
    try { sources = JSON.parse(r.sources) as Source[] } catch { /* keep empty */ }
    return { ...r, sources }
  })
}

/** Hosts most often cited in answers since `since`, for the "who gets cited instead" list. */
export async function topSourceHosts(db: D1Database, trackerId: number, since: string, limit = 8): Promise<Array<{ host: string; count: number }>> {
  const { results } = await db
    .prepare(
      `SELECT json_extract(s.value, '$.host') AS host, COUNT(*) AS count
       FROM runs r, json_each(r.sources) s
       WHERE r.tracker_id = ? AND r.day >= ? AND r.status = 'ok' AND json_extract(s.value, '$.host') <> ''
       GROUP BY host ORDER BY count DESC, host LIMIT ?`,
    )
    .bind(trackerId, since, limit)
    .all<{ host: string; count: number }>()
  return results
}
