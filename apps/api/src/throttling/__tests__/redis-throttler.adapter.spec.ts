import { describe, expect, it, vi } from 'vitest';
import { redisFake } from '../../__tests__/store-fakes.spec-support';
import { RedisThrottlerStorage } from '../infrastructure/redis-throttler.adapter';

/** A client on which defining a command makes `run` answer it, as ioredis adds a method per script. */
function scriptedRedis(reply: () => Promise<unknown>) {
  const run = vi.fn(reply);
  const defineCommand = vi.fn((name: string) => {
    Object.assign(redis, { [name]: run });
  });
  const redis = redisFake({ defineCommand });
  return { redis, run };
}

describe('RedisThrottlerStorage', () => {
  it('registers the increment script once, as a command', () => {
    const { redis } = scriptedRedis(async () => [1, 60_000, 0, 0]);

    new RedisThrottlerStorage(redis);
    // A second storage on the same shared client reuses the command.
    new RedisThrottlerStorage(redis);

    expect(redis.defineCommand).toHaveBeenCalledTimes(1);
    expect(redis.defineCommand).toHaveBeenCalledWith(
      'throttleIncrement',
      expect.objectContaining({ numberOfKeys: 2, lua: expect.stringContaining("'INCR'") }),
    );
  });

  it('runs the command on the throttle key and maps its reply', async () => {
    const { redis, run } = scriptedRedis(async () => [101, 30_500, 1, 59_001]);
    const storage = new RedisThrottlerStorage(redis);

    const record = await storage.increment('user:ana', 60_000, 100, 60_000, 'default');

    expect(run).toHaveBeenCalledWith(
      'throttle:default:user:ana',
      'throttle:default:user:ana:blocked',
      60_000,
      60_000,
      100,
    );
    expect(record).toEqual({
      totalHits: 101,
      timeToExpire: 31,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
  });

  it('fails open when Redis is unavailable', async () => {
    const { redis } = scriptedRedis(async () => {
      throw new Error("Stream isn't writeable and enableOfflineQueue options is false");
    });
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('ip:1.2.3.4', 60_000, 100, 0, 'default')).resolves.toEqual({
      totalHits: 0,
      timeToExpire: 0,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });
});
