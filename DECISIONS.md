# Decisions

Judgement calls made during the overnight build on 2026-11-27, newest last. Each says how to change it.

### D-1: Name and home
- **Decision:** "Cited", served at `cited.codewithsammy.com` (workers.dev until the zone is on Cloudflare). Repo `therealsammy/cited`.
- **Why:** being cited is the thing it measures, and it sits well next to Readable and Lift.
- **How to reverse:** rename `name` in `wrangler.jsonc` and the wordmark in `public/index.html`.

### D-2: One Worker, static page, D1 for history
- **Decision:** the same shape as Readable: static assets for the page, `/api/*` in the Worker, plain HTML, CSS and one ES module. History lives in D1 (one row per question, engine and UTC day).
- **Why:** D1's free plan (5 GB, 100,000 writes a day) covers years of daily runs. KV's 1,000 writes a day would not.
- **How to reverse:** swap `src/db.ts` for another store; the rest only calls its functions.

### D-3: Free plan limits checked (Cloudflare docs, 2026-11-27)
- **Decision:** design for 10 ms CPU per invocation (HTTP and cron), 50 external subrequests and 1,000 Cloudflare-service subrequests per invocation, 6 open connections, 5 cron triggers per account, 15 minutes wall time per cron run, 100,000 requests a day. Workers AI: 10,000 Neurons a day free.
- **Why:** the 2026-02-11 changelog raised subrequest limits on paid plans only; the free plan keeps 50 external and 1,000 internal.
- **How to reverse:** raise `BATCH_SIZE` in `src/runner.ts` on Workers Paid.
- **Confidence:** high.

### D-4: Cron every 30 minutes, small batches
- **Decision:** one cron trigger, `*/30 * * * *`. Each run asks up to 12 owed (question, engine) pairs, 4 at a time. Errors are stored and retried on later runs, at most 3 attempts per day.
- **Options considered:** one daily run (would hit 50 subrequests with more than about 45 answers a day, and one bad minute loses a day); Queues (more moving parts for no gain at this size).
- **Why:** 48 runs a day x 12 = 576 answers a day of capacity with one trigger, well under every limit, and idle runs cost almost nothing (one D1 query).
- **How to reverse:** change `triggers.crons` and `BATCH_SIZE`.
- **Confidence:** high.

### D-5: Owner token, public read
- **Decision:** writes need `ADMIN_TOKEN` (bearer, constant-time compare). Trackers can be public (anyone can read) or private (owner only). Visitors get a one-question try box limited to `PUBLIC_ENGINES`, Workers AI by default, 4 a minute per visitor.
- **Options considered:** Cloudflare Access (free up to 50 users, but a dashboard step and overkill for one owner); open sign-up (would let strangers spend Sam's API credit).
- **Why:** the paid engines bill Sam, so only Sam can schedule questions. The try box still lets visitors see what the tool does.
- **How to reverse:** add engines to `PUBLIC_ENGINES` in `wrangler.jsonc` (Gemini is a good second, inside its free search allowance).
- **Confidence:** high.

### D-6: Engines and APIs (docs read 2026-11-27)
- **Decision:** Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, recall only), Gemini `generateContent` with the `google_search` tool, Claude via the official `@anthropic-ai/sdk` with the `web_search_20260209` server tool, OpenAI Responses API with `web_search`, Perplexity Agent API (`/v1/agent`, effort `fast`).
- **Why:** each is the provider's current documented way to get an answer with its sources. Perplexity's docs now point Sonar users to the Agent API, so Cited uses that. Model names are `vars`, not code.
- **Notes:** Claude runs at effort `low` with at most 3 searches and `fallbacks: "default"` (server-side refusal fallback). Gemini grounding URIs are redirects, so the host comes from the chunk title. Perplexity results count as cited only when the answer's `[n]` markers point at them, when there are markers. OpenAI's sources are its `url_citation` annotations. Perplexity pricing for the Agent API was not on the page I read, so its cost line is an estimate.
- **How to reverse:** each engine is one file in `src/engines/`.
- **Confidence:** medium. None of the paid engines were called for real (no keys in this sandbox); the adapters are tested against the documented response shapes.

### D-7: What counts as cited and mentioned
- **Decision:** cited means a cited source is on the domain or a subdomain (`blog.example.com` counts for `example.com`; `notexample.com` does not). Mentioned means the domain or a brand name appears as a whole word in the answer. Rank counts distinct hosts.
- **Why:** these are the two things people mean by "showing up in AI answers", and they can differ: an answer can name you without linking, or link you without naming you.
- **How to reverse:** `src/match.ts`.

### D-8: Same prompt for every engine
- **Decision:** every engine gets the user's question plus a short system prompt: answer as for a person, under 200 words, recommend specific sites by name where it helps. Workers AI is also asked to write domains, since it has no links.
- **Why:** fair comparison across engines, and short answers keep token costs down.
- **How to reverse:** `SYSTEM_PROMPT` in `src/engines/types.ts`.
- **Confidence:** medium. The nudge to name sites slightly raises mention rates for everyone.

### D-9: Chart colours validated, fifth line dashed
- **Decision:** one colour per engine in fixed order (cobalt, teal, violet, magenta, green), with a separate set for graphite. Both pass the dataviz palette checker's lightness, chroma, adjacent colour-blind separation and normal-vision checks. Magenta on paper is under 3:1, so the chart always has a legend, end labels on desktop and a table view. Perplexity's line is dashed so it never depends on hue alone. No orange or coral.
- **How to reverse:** `--eng-*` in `public/tokens.css` and `DASHED` in `public/app.js`.

### D-10: Day boundaries in UTC
- **Decision:** "today" is the UTC date. With a 30-minute cron, the first answers of a day land shortly after midnight UTC.
- **How to reverse:** `today()` in `src/runner.ts`.

### D-11: Screenshots use made-up data
- **Decision:** `pnpm screenshots` serves `public/` and mocks `/api/*` from `scripts/fixtures.mjs`. The numbers in the screenshots are invented, not real results.
- **Why:** no engine keys or Cloudflare account in the build sandbox.

### D-12: Sign-in through Lattice
- **Decision:** every request needs a Lattice sign-in (`withSso` from `src/sso.ts`), except `/robots.txt`, `/favicon.svg` and `/fonts/`. Assets run through the Worker first so the HTML is gated too. Rate limits key on the signed-in person.
- **Why:** Sam asked for one login across all tools, limited to people he adds. Lattice decides who may use which tool. Details and alternatives are in Lattice's DECISIONS.md, D-36 to D-42.
- **How to reverse:** export `app` as the default again in `src/index.ts` and set `run_worker_first` back in `wrangler.jsonc`.


- **Report downloads (PDF and CSV), 2026-11-30:** drawn in the browser by the shared report kit (`public/report-kit.js`, jsPDF inside, loaded only on the first click) with Barlow TTFs from `public/fonts/`. It works the same under `wrangler dev` and in production, costs no Worker CPU and no Browser Rendering minutes, and matches the PDF style of every other tool. The kit lives in therealsammy/survey `report-kit/`; change it there and copy it in with `pnpm report-kit:sync ../<this repo>`. Do not edit the copy here.
