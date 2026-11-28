/**
 * Per-visitor limit. Uses the Workers Rate Limiting binding when it is bound
 * (approximate, per Cloudflare location) and a per-isolate window otherwise,
 * so local dev and tests still get a limit.
 */
const WINDOW_MS = 60_000
const FALLBACK_LIMIT = 4
const memory = new Map<string, number[]>()

export async function allow(binding: RateLimit | undefined, key: string): Promise<boolean> {
  if (binding) {
    const { success } = await binding.limit({ key })
    return success
  }
  const now = Date.now()
  const hits = (memory.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  if (hits.length >= FALLBACK_LIMIT) {
    memory.set(key, hits)
    return false
  }
  hits.push(now)
  memory.set(key, hits)
  if (memory.size > 5000) memory.clear()
  return true
}

/** Test helper. */
export function resetMemoryLimiter(): void {
  memory.clear()
}
