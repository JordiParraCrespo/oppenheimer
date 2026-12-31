import { describe, expect, it } from 'vitest';
import { freshInputTokens } from '../index.js';

describe('freshInputTokens', () => {
  // Regression: a bot's cached input is counted twice, once as input and once as cache.
  it('takes the cached share out of the input, and never answers below zero', () => {
    const counts = { cacheReadTokens: 700, cacheWriteTokens: 200 };
    expect(freshInputTokens({ inputTokens: 1_000, ...counts })).toBe(100);
    expect(freshInputTokens({ inputTokens: 10, ...counts })).toBe(0);
  });
});
