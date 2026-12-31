import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { redisFake } from '../../__tests__/store-fakes.spec-support';
import { configStub } from '../../config/__tests__/config-stub';
import { RedisAuthFailureLimiter } from '../infrastructure/redis-auth-failure-limiter.adapter';
import { RedisThrottlerStorage } from '../infrastructure/redis-throttler.adapter';

function pipelinedRedis(
  replies: [Error | null, unknown][] = [
    [null, -2],
    [null, 0],
  ],
) {
  const multi = {
    pttl: vi.fn().mockReturnThis(),
    exists: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue(replies),
  };
  return {
    client: redisFake({
      multi: vi.fn(() => multi),
      set: vi.fn(async () => 'OK' as const),
    }),
    multiChain: multi,
  };
}

describe('RedisAuthFailureLimiter', () => {
  let storage: RedisThrottlerStorage;
  let redis: ReturnType<typeof pipelinedRedis>;
  let limiter: RedisAuthFailureLimiter;
  let clock: FakeClock;

  // The `throttling` section at its defaults unless a test passes its own.
  const build = (config: ConfigService = configStub()) =>
    new RedisAuthFailureLimiter(storage, redis.client, config, clock);

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    storage = new RedisThrottlerStorage(redisFake());
    vi.spyOn(storage, 'increment').mockResolvedValue({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    redis = pipelinedRedis();
    clock = new FakeClock(Time.fromDate(new Date('2027-01-01T12:00:00.000Z')));
    limiter = build();
  });

  it('counts a refusal on the rate limiter’s own counter, with the deployment’s limit, window and block', () => {
    // Distinct numbers, so a window read as the block (or the reverse) fails;
    // the defaults themselves are `tuning.config.spec.ts`'s.
    limiter = build(
      configStub({
        throttling: {
          authFailureLimit: 2,
          authFailureWindowSeconds: 300,
          authFailureBlockSeconds: 900,
        },
      }),
    );
    limiter.recordFailure('6.6.6.6');

    expect(storage.increment).toHaveBeenCalledWith(
      'ip:6.6.6.6',
      300_000,
      2,
      900_000,
      'auth-failures',
    );
  });

  it('answers the block and the voucher in one round trip', async () => {
    redis = pipelinedRedis([
      [null, 42_500],
      [null, 0],
    ]);
    limiter = build();

    await expect(limiter.retryAfter('6.6.6.6', 'cred:abc')).resolves.toBe(43);
    expect(redis.client.multi).toHaveBeenCalledTimes(1);
    expect(redis.multiChain.pttl).toHaveBeenCalledWith('throttle:auth-failures:ip:6.6.6.6:blocked');
    expect(redis.multiChain.exists).toHaveBeenCalledWith('throttle:auth-ok:cred:abc');
  });

  it('lets a vouched credential through a blocked address', async () => {
    // One broken client behind a shared address must not lock out the callers
    // beside it whose credentials work.
    redis = pipelinedRedis([
      [null, 42_500],
      [null, 1],
    ]);
    limiter = build();

    await expect(limiter.retryAfter('6.6.6.6', 'cred:abc')).resolves.toBe(0);
  });

  it('answers 0 for an address that is not blocked', async () => {
    await expect(limiter.retryAfter('6.6.6.6', 'cred:abc')).resolves.toBe(0);
  });

  it('fails open when Redis cannot answer', async () => {
    const warn = vi.mocked(Logger.prototype.warn);
    warn.mockClear();
    redis.multiChain.exec.mockRejectedValue(new Error('Connection is closed'));

    await expect(limiter.retryAfter('6.6.6.6', 'cred:abc')).resolves.toBe(0);
    expect(warn.mock.calls).toStrictEqual([
      [{ message: 'Auth failure budget unavailable; allowing', error: 'Connection is closed' }],
    ]);
  });

  it('writes a voucher once per refresh interval, not once per request', () => {
    limiter.recordSuccess('cred:abc');
    limiter.recordSuccess('cred:abc');
    limiter.recordSuccess('cred:other');

    expect(redis.client.set).toHaveBeenCalledTimes(2);
    expect(redis.client.set).toHaveBeenCalledWith('throttle:auth-ok:cred:abc', '1', 'EX', 600);

    clock.advance(Duration.milliseconds(Duration.minutes(5).toMilliseconds() - 1));
    limiter.recordSuccess('cred:abc');
    expect(redis.client.set).toHaveBeenCalledTimes(2);
    clock.advance(Duration.milliseconds(1));
    limiter.recordSuccess('cred:abc');
    expect(redis.client.set).toHaveBeenCalledTimes(3);
  });

  it('warns once when it cannot count a refusal, never with the caller’s address', async () => {
    const warn = vi.mocked(Logger.prototype.warn);
    warn.mockClear();
    vi.spyOn(storage, 'increment').mockRejectedValue(new Error('redis down'));

    limiter.recordFailure('6.6.6.6');

    await vi.waitFor(() =>
      expect(warn.mock.calls).toStrictEqual([
        [{ message: 'Auth failure not counted', error: 'redis down' }],
      ]),
    );
  });
});
