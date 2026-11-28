# Deploying Cited

Everything here stays on the Cloudflare Workers free plan. The paid parts are the AI engine keys, and each one is optional.

## First deploy (workers.dev)

1. `pnpm install`
2. `npx wrangler login` (skip if `npx wrangler whoami` already shows your account).
3. Create the database: `npx wrangler d1 create cited`. Copy the `database_id` it prints into `wrangler.jsonc`, replacing the zeros.
4. Create the tables: `pnpm db:migrate`
5. Set the owner token: `npx wrangler secret put ADMIN_TOKEN` and paste a long random string (for example the output of `openssl rand -hex 24`). Keep it in your password manager.
6. `pnpm deploy`
7. Open `https://cited.<your-subdomain>.workers.dev`, click **Owner**, paste the token, and create your first tracker. Press **Run today** to get the first answers without waiting for the cron.

Workers AI, the rate limiter and the cron trigger are created by the deploy. No dashboard steps.

## Turning on more engines

Each is one secret. Leave any of them out and that engine stays off.

```
npx wrangler secret put GEMINI_API_KEY      # aistudio.google.com > Get API key
npx wrangler secret put ANTHROPIC_API_KEY   # console.anthropic.com > API keys
npx wrangler secret put OPENAI_API_KEY      # platform.openai.com > API keys
npx wrangler secret put PERPLEXITY_API_KEY  # perplexity.ai > Settings > API
```

Set a monthly spend limit in each provider's billing page before adding the key. Model names live in `wrangler.jsonc` under `vars` (`CLAUDE_MODEL`, `OPENAI_MODEL`, `GEMINI_MODEL`, `PERPLEXITY_EFFORT`) so you can change them without touching code.

## Custom domain: cited.codewithsammy.com

Needs the `codewithsammy.com` zone on the same Cloudflare account.

1. In `wrangler.jsonc`, uncomment the `routes` line with `"custom_domain": true`.
2. `pnpm deploy`. Wrangler creates the DNS record and certificate.

## Cron trigger budget

The free plan allows 5 cron triggers per account. Cited uses 1. If the account runs out, change `triggers.crons` to an hourly schedule shared with nothing else, or remove it and press **Run today** by hand.

## After deploy

- `curl https://cited.<sub>.workers.dev/api/health` prints `{"ok":true}`.
- `curl https://cited.<sub>.workers.dev/api/engines` lists each engine and whether it has a key.
- In the dashboard, Workers > cited > Logs shows each cron run as `cited: <day> ran N, ok N, failed N`.
