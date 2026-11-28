import { hostOf } from '../domain'
import { EngineError, SYSTEM_PROMPT, postJson, type Engine, type Source } from './types'

interface ResponsesBody {
  output?: Array<{
    type: string
    content?: Array<{ type: string; text?: string; annotations?: Array<{ type: string; url?: string; title?: string }> }>
  }>
}

/** OpenAI Responses API with the web_search tool. Sources are url_citation annotations. */
export const openai: Engine = {
  id: 'openai',
  label: 'ChatGPT (web search)',
  kind: 'search',
  cost: 'About $0.01 to $0.03 (tokens plus the search tool call fee)',
  enabled: (env) => Boolean(env.OPENAI_API_KEY),
  async ask(question, ctx) {
    const body = (await postJson(ctx, 'https://api.openai.com/v1/responses', { authorization: `Bearer ${ctx.env.OPENAI_API_KEY}` }, {
      model: ctx.env.OPENAI_MODEL,
      instructions: SYSTEM_PROMPT,
      tools: [{ type: 'web_search' }],
      input: question,
    })) as ResponsesBody
    let text = ''
    const sources: Source[] = []
    for (const item of body.output ?? []) {
      if (item.type !== 'message') continue
      for (const part of item.content ?? []) {
        if (part.type !== 'output_text') continue
        text += part.text ?? ''
        for (const a of part.annotations ?? []) {
          if (a.type === 'url_citation' && a.url) sources.push({ url: a.url, title: a.title ?? '', host: hostOf(a.url) })
        }
      }
    }
    if (!text.trim()) throw new EngineError('Empty answer from OpenAI')
    return { text, sources }
  },
}
