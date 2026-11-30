# Cited

Do AI answers mention you? Cited asks ChatGPT, Claude, Gemini, Perplexity and Llama the questions your customers ask, once a day, and records whether each answer cites your site as a source or names you in the text. The tracker page draws the last 30 days per engine and lists the sites that get cited when you don't.

Live (after deploy): `https://cited.samuel-ohiri1.workers.dev`, later `https://cited.codewithsammy.com`.

![Tracker, dark](docs/screenshots/dark-desktop-3-tracker.png)

## What it measures

- **Cited:** a source the answer links to is on your domain or a subdomain. The rank (`Cited #2`) counts distinct hosts in the order the engine listed them.
- **Mentioned:** your domain or one of your brand names appears in the answer text.
- **Trend:** the share of answers that cite or mention you, per engine per day.
- **Who gets cited:** the hosts most often cited across all answers in the last 30 days.

## Engines and what they cost

Each engine turns on when its key is set. Without keys, only the free one runs.

| Engine | Kind | Key | Rough cost per question |
| --- | --- | --- | --- |
| Llama 3.3 70B (Workers AI) | Recall: no web search, answers from memory | none (binding) | Free, about 85 of the 10,000 daily Neurons |
| Gemini, Grounding with Google Search | Search | `GEMINI_API_KEY` | First 5,000 searches a month free, then $14 per 1,000 |
| Claude, web search tool | Search | `ANTHROPIC_API_KEY` | About $0.01 to $0.04 (tokens, plus $10 per 1,000 searches, capped at 3 per answer) |
| ChatGPT, Responses API `web_search` | Search | `OPENAI_API_KEY` | About $0.01 to $0.03 (tokens plus the tool call fee) |
| Perplexity Agent API | Search | `PERPLEXITY_API_KEY` | Roughly $0.005 to $0.01 at effort `fast` (check current pricing) |

A tracker with 5 questions on 4 paid engines is 20 answers a day, roughly $6 to $15 a month. Llama plus Gemini stays free at that size. Prices were read from each provider's docs on 2026-11-27; see DECISIONS.md D-6.

## How it works

One Cloudflare Worker on the free plan, with D1, Workers AI and one cron trigger.

- `public/` is static assets (no Worker run). Only `/api/*` wakes the Worker.
- The cron runs every 30 minutes. Each run asks up to 12 (question, engine) pairs still owed an answer for today (UTC), 4 at a time, and stores the verdict. Failed answers are retried on later runs, up to 3 attempts. Once the day is covered, runs do nothing.
- `src/engines/` has one small adapter per engine. Each returns the answer text and the sources it cited. `src/match.ts` turns that into cited, mentioned, rank and an excerpt.
- Owner actions (create, edit, delete, run now) need `ADMIN_TOKEN` as a bearer token, compared in constant time. Visitors can read public trackers and use the one-question try box, which runs only the engines in `PUBLIC_ENGINES` (Workers AI by default) and is rate limited to 4 a minute per visitor.

## API

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/health`, `/api/engines`, `/api/me` | anyone |
| POST | `/api/try` `{domain, question, brands?}` | anyone, rate limited, free engines only |
| GET | `/api/trackers`, `/api/trackers/:slug` | anyone for public trackers, owner for all |
| POST | `/api/trackers` `{domain, questions[], brands?, engines?, public?}` | owner |
| PATCH, DELETE | `/api/trackers/:slug` | owner |
| POST | `/api/trackers/:slug/run` | owner: ask the next batch now |
| POST, DELETE | `/api/trackers/:slug/questions[/:id]` | owner |

## Sign-in

Cited is only open to people Sam adds in Lattice. Signing in to Lattice or any codewithsammy.com tool signs you in here too, and "Sign out" in the header signs you out of all of them.

- **How:** `src/sso.ts` wraps the Worker (`withSso` in `src/index.ts`, tool id `cited`). With no valid `cws_session` cookie, pages redirect to Lattice's `/sso/start` and API calls get a 401. People without Cited ticked in Lattice see a "not for this tool" page. Cited's own `ADMIN_TOKEN` still guards the owner actions on top of the sign-in.
- **Config:** `SSO_LOGIN_URL` and `SSO_PUBLIC_KEY` in `wrangler.jsonc`. The public key is not a secret; Lattice's `npm run sso:sync -- --key .sso/public.jwk.json <this repo>` fills it in. Until it is set, the deployed Worker answers 503.
- **Local dev:** on localhost with no key, it runs as `dev@localhost`.
- **Rate limits:** counted per signed-in person (or service), not per IP.
- **Do not edit `src/sso.ts` here:** it is a copy of `sso-client/sso.ts` in therealsammy/lattice. Change it there and sync.

## Commands

```
pnpm install
pnpm db:migrate:local   # create the local D1 tables
pnpm dev                # wrangler dev on :8787 (curl "localhost:8787/__scheduled" runs the cron)
pnpm test               # Vitest inside the Workers runtime
pnpm check              # typecheck + copy lint + tests (what CI runs)
pnpm screenshots        # Playwright captures to docs/screenshots/ (made-up data, no network)
pnpm deploy             # wrangler deploy
```

Deploy steps are in [DEPLOY.md](DEPLOY.md). Judgement calls are in [DECISIONS.md](DECISIONS.md).

## Limits worth knowing

- **Answers wobble:** the same question gets different answers from one ask to the next. One reading a day per engine is a sample, which is why the page leads with the line, not a single result.
- **API is not the app:** API answers with search turned on are close to, but not the same as, what someone sees in the ChatGPT or Gemini apps, which add personalisation and location.
- **Recall is not search:** the Llama engine has no web access. Its "sources" are the domains it names from memory, which shows whether a model already knows you.
- **Gemini links:** grounding links are Google redirect URLs, so Cited takes the host from the source title Gemini returns.
