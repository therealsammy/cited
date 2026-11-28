import { EngineError, SYSTEM_PROMPT, postJson, type Engine, type Source } from './types'

interface GeminiBody {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> }
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>
      groundingSupports?: Array<{ groundingChunkIndices?: number[] }>
    }
  }>
}

/**
 * Gemini with Grounding with Google Search. Chunk URIs are Google redirect
 * links, so the host comes from the chunk title, which is the source domain.
 */
export const gemini: Engine = {
  id: 'gemini',
  label: 'Gemini (Google Search)',
  kind: 'search',
  cost: 'Free for the first 5,000 searches a month, then $14 per 1,000',
  enabled: (env) => Boolean(env.GEMINI_API_KEY),
  async ask(question, ctx) {
    const model = encodeURIComponent(ctx.env.GEMINI_MODEL)
    const body = (await postJson(
      ctx,
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { 'x-goog-api-key': ctx.env.GEMINI_API_KEY ?? '' },
      {
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: question }] }],
        tools: [{ google_search: {} }],
      },
    )) as GeminiBody
    const cand = body.candidates?.[0]
    const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('')
    if (!text.trim()) throw new EngineError('Empty answer from Gemini')
    const chunks = cand?.groundingMetadata?.groundingChunks ?? []
    const used = new Set((cand?.groundingMetadata?.groundingSupports ?? []).flatMap((s) => s.groundingChunkIndices ?? []))
    const sources: Source[] = []
    chunks.forEach((c, i) => {
      if (used.size && !used.has(i)) return
      const title = (c.web?.title ?? '').toLowerCase().replace(/^www\./, '')
      if (c.web?.uri) sources.push({ url: c.web.uri, title, host: title })
    })
    return { text, sources }
  },
}
