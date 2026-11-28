import { hostMatches } from './domain'
import type { Answer, Source } from './engines/types'

export interface Verdict {
  /** The domain or a brand name appears in the answer text. */
  mentioned: boolean
  /** A source the answer cites is on the domain. */
  cited: boolean
  /** 1-based rank of the first cited source on the domain, counting distinct hosts. */
  position: number | null
  sources: Source[]
  excerpt: string
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const EXCERPT = 240

function termPattern(domain: string, brands: string[]): RegExp {
  const terms = [domain, ...brands.map((b) => b.trim()).filter((b) => b.length >= 2)]
  return new RegExp(`(?<![\\w.-])(?:www\\.)?(?:${terms.map(escapeRe).join('|')})(?![\\w-]|\\.\\w)`, 'i')
}

/** The sentence around the first mention, or the start of the answer. */
function excerptAround(text: string, at: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (at < 0) return flat.length > EXCERPT ? `${flat.slice(0, EXCERPT - 1).trimEnd()}…` : flat
  const idx = Math.max(0, Math.min(at, flat.length))
  const start = Math.max(0, flat.lastIndexOf('. ', idx) + 2, idx - EXCERPT / 2)
  const slice = flat.slice(start, start + EXCERPT)
  return `${start > 0 ? '…' : ''}${slice.trim()}${start + EXCERPT < flat.length ? '…' : ''}`
}

/** Dedupe sources by URL, keeping the first. */
function uniqueSources(sources: Source[]): Source[] {
  const seen = new Set<string>()
  return sources.filter((s) => (seen.has(s.url) ? false : (seen.add(s.url), true)))
}

export function judge(answer: Answer, domain: string, brands: string[]): Verdict {
  const sources = uniqueSources(answer.sources).slice(0, 20)
  const hosts: string[] = []
  for (const s of sources) if (s.host && !hosts.includes(s.host)) hosts.push(s.host)
  const rank = hosts.findIndex((h) => hostMatches(h, domain))

  const flat = answer.text.replace(/\s+/g, ' ')
  const hit = termPattern(domain, brands).exec(flat)
  return {
    mentioned: Boolean(hit),
    cited: rank >= 0,
    position: rank >= 0 ? rank + 1 : null,
    sources,
    excerpt: excerptAround(flat, hit ? hit.index : -1),
  }
}
