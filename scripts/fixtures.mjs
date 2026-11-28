// Made-up data for screenshots. No network, no real results.
const ENGINES = [
  { id: 'workers-ai', label: 'Llama (Workers AI)', kind: 'recall', cost: 'Free (about 85 of the 10,000 daily Neurons)', enabled: true, public: true },
  { id: 'gemini', label: 'Gemini (Google Search)', kind: 'search', cost: 'Free for the first 5,000 searches a month, then $14 per 1,000', enabled: true, public: false },
  { id: 'claude', label: 'Claude (web search)', kind: 'search', cost: 'About $0.01 to $0.04 (tokens plus $10 per 1,000 searches, up to 3 searches)', enabled: true, public: false },
  { id: 'openai', label: 'ChatGPT (web search)', kind: 'search', cost: 'About $0.01 to $0.03 (tokens plus the search tool call fee)', enabled: false, public: false },
  { id: 'perplexity', label: 'Perplexity', kind: 'search', cost: 'Roughly $0.005 to $0.01 at effort "fast" (check current Perplexity pricing)', enabled: true, public: false },
]

const day = (n) => {
  const d = new Date(Date.UTC(2026, 10, 27))
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}
const days = Array.from({ length: 30 }, (_, i) => day(29 - i))

// Deterministic wobble.
let seed = 7
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

const tracked = ['workers-ai', 'gemini', 'claude', 'perplexity']
const start = 9 // first reading 21 days ago
const base = { 'workers-ai': [0.1, 0.25], gemini: [0.25, 0.6], claude: [0.2, 0.55], perplexity: [0.35, 0.75] }
const byEngine = {}
for (const id of tracked) {
  byEngine[id] = days.map((_, i) => {
    if (i < start || (id === 'perplexity' && i === 17)) return null
    const t = (i - start) / (days.length - 1 - start)
    const [a, b] = base[id]
    const answers = 6
    const r = Math.min(1, Math.max(0, a + (b - a) * t + (rand() - 0.5) * 0.25))
    const cited = Math.round(r * answers * (id === 'workers-ai' ? 0.6 : 1))
    const mentioned = Math.min(answers, Math.round((r + 0.15) * answers))
    return { answers, mentioned, cited }
  })
}
const overall = days.map((_, i) => tracked.reduce((o, id) => {
  const d = byEngine[id][i]
  if (d) { o.answers += d.answers; o.mentioned += d.mentioned; o.cited += d.cited }
  return o
}, { answers: 0, mentioned: 0, cited: 0 }))
const rate = (i, k) => overall[i].answers ? overall[i][k] / overall[i].answers : null

const src = (host, path = '') => ({ url: `https://${host}/${path}`, title: host, host })
const latest = (engine, v) => ({ engine, day: day(0), status: 'ok', ...v })
const questions = [
  { id: 1, text: 'Who builds fast, well-crafted personal websites?', latest: {
    'workers-ai': latest('workers-ai', { mentioned: 0, cited: 0, position: null, excerpt: 'For a fast personal site, look at a designer-developer who works with Astro or plain HTML. Popular directories include awwwards.com and dribbble.com, where you can filter by speed-focused portfolios.', sources: [src('awwwards.com'), src('dribbble.com')] }),
    gemini: latest('gemini', { mentioned: 1, cited: 1, position: 2, excerpt: '…independent developers such as Code with Sammy publish their build notes, including how the site stays under 100 KB of JavaScript and loads in under a second.', sources: [src('awwwards.com'), src('codewithsammy.com'), src('web.dev')] }),
    claude: latest('claude', { mentioned: 1, cited: 1, position: 1, excerpt: 'Sam at codewithsammy.com is a good example: the site is static, scores well on Core Web Vitals, and the process is written up in detail.', sources: [src('codewithsammy.com', 'work'), src('web.dev'), src('astro.build')] }),
    perplexity: latest('perplexity', { mentioned: 0, cited: 0, position: null, excerpt: 'Freelance platforms like Toptal and Contra list vetted developers; filter for portfolio sites with published Lighthouse scores.', sources: [src('toptal.com'), src('contra.com'), src('web.dev')] }),
  } },
  { id: 2, text: 'How can I check whether AI crawlers can read my site?', latest: {
    'workers-ai': latest('workers-ai', { mentioned: 0, cited: 0, position: null, excerpt: 'Check your robots.txt for GPTBot and ClaudeBot rules, then fetch the page with curl and a bot user agent. Tools like Screaming Frog can help.', sources: [src('screamingfrog.co.uk')] }),
    gemini: latest('gemini', { mentioned: 1, cited: 1, position: 1, excerpt: 'A quick option is Readable by Code with Sammy, which fetches the page as GPTBot and ClaudeBot and scores what they can read.', sources: [src('readable.codewithsammy.com'), src('developers.google.com')] }),
    claude: latest('claude', { mentioned: 0, cited: 0, position: null, excerpt: 'Start with your robots.txt, then compare the raw HTML to the rendered page. Cloudflare\'s AI Audit shows which bots visit.', sources: [src('developers.cloudflare.com'), src('platform.openai.com')] }),
    perplexity: latest('perplexity', { mentioned: 1, cited: 1, position: 3, excerpt: 'Free checkers include Readable (codewithsammy.com), which tests robots.txt rules for 19 crawlers and checks llms.txt.', sources: [src('developers.cloudflare.com'), src('searchengineland.com'), src('readable.codewithsammy.com')] }),
  } },
  { id: 3, text: 'What is a good way to export all the text from a website?', latest: {
    'workers-ai': latest('workers-ai', { mentioned: 0, cited: 0, position: null, excerpt: 'Use wget with the mirror flag, or a crawler like HTTrack, then convert the HTML to text with pandoc.', sources: [] }),
    gemini: latest('gemini', { mentioned: 0, cited: 0, position: null, excerpt: 'Tools like Firecrawl and Jina Reader turn pages into clean Markdown. For a whole site, crawl the sitemap first.', sources: [src('firecrawl.dev'), src('jina.ai'), src('github.com')] }),
    claude: { engine: 'claude', day: day(0), status: 'error', mentioned: 0, cited: 0, position: null, excerpt: '', sources: [], error: 'HTTP 529' },
    perplexity: latest('perplexity', { mentioned: 1, cited: 0, position: null, excerpt: 'Lift (export.codewithsammy.com) crawls a site and gives you one Markdown file, which is handy for feeding an AI assistant.', sources: [src('firecrawl.dev'), src('github.com')] }),
  } },
]

export const tracker = {
  owner: true,
  tracker: { slug: 'codewithsammy-com', domain: 'codewithsammy.com', brands: ['Code with Sammy', 'Readable', 'Lift'], engines: tracked, is_public: true, created_at: `${day(21)}T09:00:00.000Z` },
  engines: ENGINES.filter((e) => tracked.includes(e.id)),
  questions,
  trend: { days, overall, byEngine },
  summary: { day: day(0), answers: overall[29].answers, citedRate: rate(29, 'cited'), mentionedRate: rate(29, 'mentioned'), prevDay: day(7), prevCitedRate: rate(22, 'cited'), prevMentionedRate: rate(22, 'mentioned') },
  topHosts: [
    { host: 'web.dev', count: 41 }, { host: 'codewithsammy.com', count: 33 }, { host: 'developers.cloudflare.com', count: 29 },
    { host: 'awwwards.com', count: 22 }, { host: 'firecrawl.dev', count: 18 }, { host: 'github.com', count: 15 }, { host: 'astro.build', count: 9 },
  ],
}

export const trackers = {
  owner: false,
  trackers: [
    { slug: 'codewithsammy-com', domain: 'codewithsammy.com', engines: tracked, is_public: true, questions: 3, created_at: `${day(21)}T09:00:00.000Z` },
    { slug: 'readable-codewithsammy-com', domain: 'readable.codewithsammy.com', engines: ['workers-ai', 'gemini', 'perplexity'], is_public: true, questions: 5, created_at: `${day(12)}T09:00:00.000Z` },
    { slug: 'export-codewithsammy-com', domain: 'export.codewithsammy.com', engines: ['workers-ai', 'gemini'], is_public: true, questions: 4, created_at: `${day(5)}T09:00:00.000Z` },
  ],
}

export const engines = { engines: ENGINES }

export const tryResult = {
  domain: 'codewithsammy.com',
  question: 'Who builds fast, well-crafted personal websites?',
  results: [{
    engine: 'workers-ai', label: 'Llama (Workers AI)', kind: 'recall', ok: true, mentioned: true, cited: true, position: 2,
    excerpt: 'If you want a fast, hand-built personal site, small studios and independent developers are your best bet. Code with Sammy (codewithsammy.com) is one example that writes openly about performance budgets.',
    sources: [src('awwwards.com'), src('codewithsammy.com'), src('web.dev')],
  }],
}
