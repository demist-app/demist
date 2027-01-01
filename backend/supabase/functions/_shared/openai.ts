// The OpenAI text model, its settings and its price, for every function here.
// gpt-4o-mini, gpt-4.1 and gpt-4.1-mini are switched off on 2027-01-14:
// https://developers.openai.com/api/docs/deprecations
//
// No imports and no Deno, so web/scripts can load this file in Node.

export const CHAT_MODEL = 'gpt-6-luna'
export type Effort = 'none' | 'low' | 'medium' | 'high'

// US dollars per million tokens. cacheWrite is a long input's first use.
const PRICE = { input: 0.10, cached: 0.01, cacheWrite: 0.125, output: 0.50 }
const THINKING_ROOM = 12_000

/**
 * The model part of a chat/completions body. This model thinks first unless
 * told not to, which is slower and costs output tokens. It refuses a
 * temperature while thinking, and refuses max_tokens always (both answer 400).
 * maxTokens is for the answer: thinking is counted in the same limit, so it
 * gets room of its own.
 */
export function chatModel(o: { temperature?: number; maxTokens?: number; effort?: Effort } = {}) {
  const effort = o.effort ?? 'none'
  return {
    model: CHAT_MODEL,
    reasoning_effort: effort,
    ...(effort === 'none' && o.temperature !== undefined ? { temperature: o.temperature } : {}),
    ...(o.maxTokens ? { max_completion_tokens: o.maxTokens + (effort === 'none' ? 0 : THINKING_ROOM) } : {}),
  }
}

// deno-lint-ignore no-explicit-any
export function chatCost(usage: any): number {
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0
  const written = usage?.prompt_tokens_details?.cache_write_tokens ?? 0
  const fresh = (usage?.prompt_tokens ?? 0) - cached - written
  return (fresh * PRICE.input + cached * PRICE.cached + written * PRICE.cacheWrite + (usage?.completion_tokens ?? 0) * PRICE.output) / 1e6
}
