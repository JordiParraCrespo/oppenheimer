/**
 * The retry policy's whole decision table: what is sent again and after how
 * long, what never is (an account out of credit, a stream that handed out a
 * tool call, a refused key), and when a rate limit is left to the caller.
 * How the turn acts on it is `turn.spec.ts`.
 */
import { describe, expect, it } from 'vitest';
import { ModelError } from '../../models/model.errors';
import { RetryFailoverPolicy } from '../failover';

const NOW = new Date('2026-12-20T10:00:00Z');
const policy = new RetryFailoverPolicy({ random: () => 0.5 });
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe('RetryFailoverPolicy', () => {
  it.each([
    [
      'overloaded, first failure',
      new ModelError('overloaded', 'p', 'busy'),
      1,
      { do: 'retry', afterMs: 1_000 },
    ],
    [
      'overloaded, third failure',
      new ModelError('overloaded', 'p', 'busy'),
      3,
      { do: 'retry', afterMs: 4_000 },
    ],
    ['overloaded, fourth failure', new ModelError('overloaded', 'p', 'busy'), 4, { do: 'give_up' }],
    [
      'network, fourth failure',
      new ModelError('network', 'p', 'reset'),
      4,
      { do: 'retry', afterMs: 8_000 },
    ],
    ['network, fifth failure', new ModelError('network', 'p', 'reset'), 5, { do: 'give_up' }],
    [
      'rate limited until 5 s from now',
      new ModelError('rate_limited', 'p', 'slow', { resetAt: later(5_000) }),
      1,
      { do: 'retry', afterMs: 5_000 },
    ],
    [
      'rate limited with no time',
      new ModelError('rate_limited', 'p', 'slow'),
      2,
      { do: 'retry', afterMs: 2_000 },
    ],
    [
      'rate limited past the longest wait',
      new ModelError('rate_limited', 'p', 'slow', { resetAt: later(120_000) }),
      1,
      { do: 'give_up' },
    ],
    [
      'rate limited with a time already past',
      new ModelError('rate_limited', 'p', 'slow', { resetAt: later(-1_000) }),
      1,
      { do: 'retry', afterMs: 1_000 },
    ],
    [
      'out of credit',
      new ModelError('rate_limited', 'p', 'no credit', { outOfCredit: true }),
      1,
      { do: 'give_up' },
    ],
    [
      'after a tool call was handed out',
      new ModelError('network', 'p', 'reset', { afterToolCall: true }),
      1,
      { do: 'give_up' },
    ],
    ['a refused key', new ModelError('auth', 'p', 'bad key'), 1, { do: 'give_up' }],
    [
      'past the context window',
      new ModelError('context_too_long', 'p', 'too long'),
      1,
      { do: 'give_up' },
    ],
  ] as const)('%s: %o', (_name, error, attempt, decision) => {
    expect(policy.decide(error, attempt, NOW)).toEqual(decision);
  });

  it('never waits past the cap, and spreads the waits', () => {
    const capped = new RetryFailoverPolicy({ retries: { network: 10 }, random: () => 0.5 });
    expect(capped.decide(new ModelError('network', 'p', 'x'), 9, NOW)).toEqual({
      do: 'retry',
      afterMs: 30_000,
    });
    const low = new RetryFailoverPolicy({ random: () => 0 }).decide(
      new ModelError('network', 'p', 'x'),
      1,
      NOW,
    );
    const high = new RetryFailoverPolicy({ random: () => 0.999 }).decide(
      new ModelError('network', 'p', 'x'),
      1,
      NOW,
    );
    expect(low).toEqual({ do: 'retry', afterMs: 800 });
    expect(high).toEqual({ do: 'retry', afterMs: 1_200 });
  });
});
