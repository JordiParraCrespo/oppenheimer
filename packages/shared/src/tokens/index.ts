/** Tokens of one model, the way a turn or a meter bucket counts them. */
export interface TokenCounts {
  /** Input not read from the cache. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * The input a model read fresh, where a provider counts what it read from the
 * cache and wrote to it as input too: a bot's turns do, a `TokenCounts` does
 * not. Never below zero, for a provider whose cached share is reported past
 * its input.
 */
export function freshInputTokens(counts: Omit<TokenCounts, 'outputTokens'>): number {
  return Math.max(0, counts.inputTokens - counts.cacheReadTokens - counts.cacheWriteTokens);
}
