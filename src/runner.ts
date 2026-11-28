import { dueJobs, saveRun, type Job } from './db'
import { enabledEngineIds, engineById } from './engines'
import { EngineError, type Answer, type EngineContext } from './engines/types'
import { judge } from './match'

/** External calls per invocation. The free plan allows 50; D1 calls count separately (1,000). */
export const BATCH_SIZE = 12
/** The free plan allows 6 open connections at once. */
const CONCURRENCY = 4

export const today = (now = new Date()) => now.toISOString().slice(0, 10)

async function runJob(job: Job, day: string, ctx: EngineContext): Promise<'ok' | 'error'> {
  const engine = engineById(job.engine)
  if (!engine) return 'error'
  try {
    const answer: Answer = await engine.ask(job.question, ctx)
    await saveRun(ctx.env.DB, job, day, { verdict: judge(answer, job.domain, job.brands) })
    return 'ok'
  } catch (err) {
    const reason = err instanceof EngineError ? err.message : err instanceof Error ? `${err.name}: ${err.message}` : 'Unknown error'
    console.error('engine failed', job.engine, reason)
    await saveRun(ctx.env.DB, job, day, { error: reason })
    return 'error'
  }
}

export interface BatchResult { day: string; ran: number; ok: number; failed: number; remaining: boolean }

/** Ask the next batch of questions owed an answer today. Safe to run twice at once: writes are upserts. */
export async function runBatch(env: Env, opts: { fetch?: typeof fetch; trackerId?: number; now?: Date } = {}): Promise<BatchResult> {
  const day = today(opts.now)
  const engines = enabledEngineIds(env)
  const jobs = await dueJobs(env.DB, day, engines, BATCH_SIZE + 1, opts.trackerId)
  const batch = jobs.slice(0, BATCH_SIZE)
  const ctx: EngineContext = { env, fetch: opts.fetch ?? fetch.bind(globalThis) }
  let ok = 0
  let cursor = 0
  const worker = async () => {
    while (cursor < batch.length) {
      const job = batch[cursor++]
      if (job && (await runJob(job, day, ctx)) === 'ok') ok++
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batch.length) }, worker))
  return { day, ran: batch.length, ok, failed: batch.length - ok, remaining: jobs.length > BATCH_SIZE }
}
