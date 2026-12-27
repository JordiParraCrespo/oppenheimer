import { LlmError, LlmRateLimitError } from '@oppenheimer/backend-llm';
import { describe, expect, it } from 'vitest';
import { BotCompletionError } from '../bot-engine';
import { completionFailureOf } from '../completion-failure';

/**
 * What a caller logs of a completion that failed: its kind, from either model
 * stack. What breaks this: the message, which quotes the provider and through
 * it the prompt, or a fault of ours taken for a model's.
 */
describe('completionFailureOf', () => {
  it.each([
    [
      new LlmError('http', 'openrouter', 'answered 400: <prompt>', 400),
      { failure: 'http', status: 400 },
    ],
    [new LlmError('timeout', 'openrouter', 'too slow'), { failure: 'timeout' }],
    [new LlmRateLimitError('chatgpt', '429', null), { failure: 'rate_limited', status: 429 }],
    [new BotCompletionError('refused: <prompt>', 'usage_limit'), { failure: 'usage_limit' }],
    [new BotCompletionError('The completion ended cancelled.', null), { failure: 'unnamed' }],
    [new Error('cache down'), null],
    ['a string', null],
  ])('reads %s', (error, expected) => {
    expect(completionFailureOf(error)).toStrictEqual(expected);
  });
});

/** What the shared log helpers print of either stack's error. What breaks this: the provider's words. */
describe('logText', () => {
  it.each([
    [new LlmError('http', 'openrouter', 'answered 400: <prompt>', 400), 'http 400'],
    [new LlmRateLimitError('chatgpt', 'slow down: <prompt>', null), 'rate_limited 429'],
    [new BotCompletionError('refused: <prompt>', 'usage_limit'), 'usage_limit'],
    [new BotCompletionError('refused: <prompt>', null), 'unnamed'],
  ])('is the kind of %s', (error, expected) => {
    expect(error.logText()).toBe(expected);
  });
});
