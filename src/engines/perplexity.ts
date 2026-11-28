import { hostOf } from '../domain'
import { EngineError, SYSTEM_PROMPT, postJson, type Engine, type Source } from './types'

interface AgentBody {
  output_text?: string
  output?: Array<{
    type: string
    results?: Array<{ id?: number | string; url?: string; title?: string }>
    content?: Array<{ type: string; text?: string }>
  }>
}

/**
 * Perplexity Agent API (the successor to Sonar). Inline [n] markers point at
 * search result ids; when there are markers, only those results count as cited.
 */
export const perplexity: Engine = {
  id: 'perplexity',
  label: 'Perplexity',
  kind: 'search',
  cost: 'Roughly $0.005 to $0.01 at effort "fast" (check current Perplexity pricing)',
  enabled: (env) => Boolean(env.PERPLEXITY_API_KEY),
  async ask(question, ctx) {
    const body = (await postJson(ctx, 'https://api.perplexity.ai/v1/agent', { authorization: `Bearer ${ctx.env.PERPLEXITY_API_KEY}` }, {
      effort: ctx.env.PERPLEXITY_EFFORT,
      instructions: SYSTEM_PROMPT,
      input: question,
    })) as AgentBody
    let text = ''
    const results: Array<{ id: string; source: Source }> = []
    for (const item of body.output ?? []) {
      if (item.type === 'search_results') {
        for (const r of item.results ?? []) {
          if (r.url) results.push({ id: String(r.id ?? results.length + 1), source: { url: r.url, title: r.title ?? '', host: hostOf(r.url) } })
        }
      } else if (item.type === 'message') {
        for (const part of item.content ?? []) if (part.type === 'output_text') text += part.text ?? ''
      }
    }
    text ||= body.output_text ?? ''
    if (!text.trim()) throw new EngineError('Empty answer from Perplexity')
    const markers = new Set([...text.matchAll(/\[(\d+)\]/g)].map((m) => m[1]))
    const cited = markers.size ? results.filter((r) => markers.has(r.id)) : results
    return { text, sources: cited.map((r) => r.source) }
  },
}
