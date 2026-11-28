import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { claude } from '../src/engines/claude'
import { gemini } from '../src/engines/gemini'
import { openai } from '../src/engines/openai'
import { perplexity } from '../src/engines/perplexity'
import { EngineError, type EngineContext } from '../src/engines/types'
import { workersAi } from '../src/engines/workers-ai'

const keys = { ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'k', GEMINI_API_KEY: 'k', PERPLEXITY_API_KEY: 'k' }

function ctxReturning(payload: unknown, status = 200, seen: Request[] = []): EngineContext {
  return {
    env: { ...env, ...keys } as Env,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Request(input, init))
      return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch,
  }
}

describe('engine adapters', () => {
  it('Claude: uses the cited pages, falls back to search results', async () => {
    const seen: Request[] = []
    const answer = await claude.ask('best x?', ctxReturning({
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
      content: [
        { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'best x' } },
        { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [
          { type: 'web_search_result', url: 'https://a.com/1', title: 'A', encrypted_content: '', page_age: null },
          { type: 'web_search_result', url: 'https://www.example.com/p', title: 'Ex', encrypted_content: '', page_age: null },
        ] },
        { type: 'text', text: 'Example is good.', citations: [
          { type: 'web_search_result_location', url: 'https://www.example.com/p', title: 'Ex', cited_text: 'x', encrypted_index: '' },
        ] },
      ],
    }, 200, seen))
    expect(answer.text).toBe('Example is good.')
    expect(answer.sources).toEqual([{ url: 'https://www.example.com/p', title: 'Ex', host: 'example.com' }])
    const sent = (await seen[0]!.json()) as { tools: Array<{ type: string }>; fallbacks: string }
    expect(sent.tools[0]!.type).toBe('web_search_20260209')
    expect(sent.fallbacks).toBe('default')
  })

  it('Claude: a refusal is an engine error', async () => {
    await expect(claude.ask('q', ctxReturning({
      id: 'm', type: 'message', role: 'assistant', model: 'm', stop_reason: 'refusal', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 }, content: [],
    }))).rejects.toBeInstanceOf(EngineError)
  })

  it('OpenAI: reads url_citation annotations', async () => {
    const answer = await openai.ask('q', ctxReturning({
      output: [
        { type: 'web_search_call', id: 'ws', status: 'completed' },
        { type: 'message', content: [{ type: 'output_text', text: 'Try example.com', annotations: [{ type: 'url_citation', url: 'https://example.com/a', title: 'E', start_index: 0, end_index: 3 }] }] },
      ],
    }))
    expect(answer.sources[0]?.host).toBe('example.com')
  })

  it('Gemini: takes the host from the chunk title and keeps only supported chunks', async () => {
    const answer = await gemini.ask('q', ctxReturning({
      candidates: [{
        content: { parts: [{ text: 'Answer ' }, { text: 'here' }] },
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'example.com' } },
            { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/def', title: 'other.org' } },
          ],
          groundingSupports: [{ segment: { text: 'Answer' }, groundingChunkIndices: [0] }],
        },
      }],
    }))
    expect(answer.text).toBe('Answer here')
    expect(answer.sources.map((s) => s.host)).toEqual(['example.com'])
  })

  it('Perplexity: keeps only results referenced by [n] markers', async () => {
    const answer = await perplexity.ask('q', ctxReturning({
      output: [
        { type: 'search_results', results: [{ id: 1, url: 'https://a.com', title: 'A' }, { id: 2, url: 'https://example.com/x', title: 'E' }] },
        { type: 'message', content: [{ type: 'output_text', text: 'Use Example [2].' }] },
      ],
    }))
    expect(answer.sources.map((s) => s.host)).toEqual(['example.com'])
  })

  it('HTTP errors become short engine errors', async () => {
    await expect(openai.ask('q', ctxReturning({ error: 'nope' }, 429))).rejects.toThrow(/HTTP 429/)
  })

  it('Workers AI: domains in the answer become its sources', async () => {
    const fakeAi = { run: async () => ({ response: 'I would start with example.com and then mdn.io.' }) }
    const answer = await workersAi.ask('q', { env: { ...env, AI: fakeAi } as unknown as Env, fetch })
    expect(answer.sources.map((s) => s.host)).toEqual(['example.com', 'mdn.io'])
  })
})
