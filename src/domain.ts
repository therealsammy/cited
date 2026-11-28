/** Domain input, hostname matching and pulling domains out of plain text. */

export class InputError extends Error {}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/

/** "https://www.Example.com/about" -> "example.com". Throws InputError when it is not a public-looking hostname. */
export function normalizeDomain(raw: string): string {
  const value = raw.trim().toLowerCase()
  if (!value) throw new InputError('Add the domain you want to track, like example.com.')
  let host: string
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(value) ? value : `https://${value}`).hostname
  } catch {
    throw new InputError("That doesn't look like a domain. Try something like example.com.")
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '')
  const labels = host.split('.')
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels.at(-1) ?? '')) {
    throw new InputError("That doesn't look like a domain. Try something like example.com.")
  }
  return host
}

/** True when host is the domain or one of its subdomains. */
export function hostMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  return h === domain || h.endsWith(`.${domain}`)
}

/** Hostname of a URL without "www.", or "" when it does not parse. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

// Common TLDs only, so "e.g." or "Node.js" in prose are not read as domains.
const TLDS = 'com|org|net|io|ai|dev|app|co|uk|us|ca|au|de|fr|nl|es|it|eu|in|ng|za|me|info|biz|edu|gov|tech|site|blog|xyz|so|sh|gg|tv|fm|ly|to|cc|page|studio|design|agency|tools|cloud'
const DOMAIN_IN_TEXT = new RegExp(`\\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${TLDS}))\\b`, 'gi')

/** Distinct domains named in free text, in order of first appearance. */
export function domainsInText(text: string): string[] {
  const seen = new Set<string>()
  for (const m of text.matchAll(DOMAIN_IN_TEXT)) {
    const d = (m[1] ?? '').toLowerCase().replace(/^www\./, '')
    if (d) seen.add(d)
  }
  return [...seen]
}
