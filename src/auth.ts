/** Owner check: a bearer token compared in constant time. No token configured means nobody is the owner. */
export async function isOwner(request: Request, env: Env): Promise<boolean> {
  const expected = env.ADMIN_TOKEN
  if (!expected || expected.length < 12) return false
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!given) return false
  const enc = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ])
  return crypto.subtle.timingSafeEqual(a, b)
}
