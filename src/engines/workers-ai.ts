import { domainsInText } from '../domain'
import { EngineError, SYSTEM_PROMPT, type Engine } from './types'

/**
 * Free, and no web search: this measures recall, what the model says from
 * memory. Domains it names in its answer count as its "sources".
 */
export const workersAi: Engine = {
  id: 'workers-ai',
  label: 'Llama (Workers AI)',
  kind: 'recall',
  cost: 'Free (about 85 of the 10,000 daily Neurons)',
  enabled: (env) => Boolean(env.AI),
  async ask(question, { env }) {
    const out = (await env.AI.run(env.WORKERS_AI_MODEL as keyof AiModels, {
      messages: [
        { role: 'system', content: `${SYSTEM_PROMPT} When you mention a website, write its domain, like example.com.` },
        { role: 'user', content: question },
      ],
      max_tokens: 500,
    } as never)) as { response?: unknown }
    const text = typeof out?.response === 'string' ? out.response : ''
    if (!text) throw new EngineError('Empty answer from Workers AI')
    return { text, sources: domainsInText(text).map((host) => ({ url: `https://${host}/`, title: host, host })) }
  },
}
