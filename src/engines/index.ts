import { claude } from './claude'
import { gemini } from './gemini'
import { openai } from './openai'
import { perplexity } from './perplexity'
import type { Engine } from './types'
import { workersAi } from './workers-ai'

/** Fixed order: it is also the chart's series order, so colours never move. */
export const ENGINES: readonly Engine[] = [workersAi, gemini, claude, openai, perplexity]

export function engineById(id: string): Engine | undefined {
  return ENGINES.find((e) => e.id === id)
}

export function enabledEngineIds(env: Env): string[] {
  return ENGINES.filter((e) => e.enabled(env)).map((e) => e.id)
}

export function publicEngineIds(env: Env): string[] {
  const allowed = new Set(String(env.PUBLIC_ENGINES).split(',').map((s) => s.trim()))
  return enabledEngineIds(env).filter((id) => allowed.has(id))
}
