// Secrets set with `wrangler secret put`. `wrangler types` does not see them.
interface __Secrets {
  ADMIN_TOKEN?: string
  ANTHROPIC_API_KEY?: string
  OPENAI_API_KEY?: string
  GEMINI_API_KEY?: string
  PERPLEXITY_API_KEY?: string
}
declare namespace Cloudflare {
  interface Env extends __Secrets {}
}
interface Env extends __Secrets {}
