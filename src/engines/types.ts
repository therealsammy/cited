export interface Source {
  url: string
  title: string
  /** Hostname without "www.". Set by the engine when the URL is a redirect (Gemini). */
  host: string
}

export interface Answer {
  text: string
  sources: Source[]
}

export interface EngineContext {
  env: Env
  fetch: typeof fetch
}

export interface Engine {
  id: string
  label: string
  /** "search" engines browse the web and cite pages. "recall" engines answer from memory. */
  kind: 'search' | 'recall'
  /** Rough cost per question, shown in the UI and README. */
  cost: string
  enabled(env: Env): boolean
  ask(question: string, ctx: EngineContext): Promise<Answer>
}

export class EngineError extends Error {}

export const SYSTEM_PROMPT =
  'Answer the question the way you would for someone asking you directly. Be concise: under 200 words. ' +
  'Where it helps, recommend specific websites, products or companies by name.'

export const TIMEOUT_MS = 45_000

/** POST JSON with a timeout; throws EngineError with a short reason on any non-2xx. */
export async function postJson(ctx: EngineContext, url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const res = await ctx.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 160).replace(/\s+/g, ' ')
    throw new EngineError(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
  }
  return res.json()
}
