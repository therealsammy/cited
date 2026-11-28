import Anthropic from '@anthropic-ai/sdk'
import { hostOf } from '../domain'
import { EngineError, SYSTEM_PROMPT, TIMEOUT_MS, type Engine, type Source } from './types'

/** Claude with the web search server tool. Sources are the pages its answer cites. */
export const claude: Engine = {
  id: 'claude',
  label: 'Claude (web search)',
  kind: 'search',
  cost: 'About $0.01 to $0.04 (tokens plus $10 per 1,000 searches, up to 3 searches)',
  enabled: (env) => Boolean(env.ANTHROPIC_API_KEY),
  async ask(question, { env, fetch }) {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, fetch, maxRetries: 0, timeout: TIMEOUT_MS })
    const res = await client.beta.messages.create({
      model: env.CLAUDE_MODEL,
      max_tokens: 4096,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: SYSTEM_PROMPT,
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 3 }],
      messages: [{ role: 'user', content: question }],
    })
    if (res.stop_reason === 'refusal') throw new EngineError('Claude declined this question')

    let text = ''
    const cited: Source[] = []
    const searched: Source[] = []
    for (const block of res.content) {
      if (block.type === 'text') {
        text += block.text
        for (const c of block.citations ?? []) {
          if (c.type === 'web_search_result_location') cited.push({ url: c.url, title: c.title ?? '', host: hostOf(c.url) })
        }
      } else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const r of block.content) searched.push({ url: r.url, title: r.title, host: hostOf(r.url) })
      }
    }
    if (!text.trim()) throw new EngineError('Empty answer from Claude')
    return { text, sources: cited.length ? cited : searched }
  },
}
