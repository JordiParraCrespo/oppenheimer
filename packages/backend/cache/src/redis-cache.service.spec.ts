import Redis from 'ioredis';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CacheService } from './cache.service';
import { type RedisCacheOptions, RedisCacheService } from './redis-cache.service';

/** A command that is refused until a test sets its reply. */
function command<Reply>(name: string) {
  return vi.fn<(...args: unknown[]) => Promise<Reply>>(async () => {
    throw new Error(`Redis.${name} was called, and this test set no reply for it`);
  });
}

/** A client that never connects; each test sets the replies of the commands it needs. */
function fakeRedis() {
  return Object.assign(new Redis({ lazyConnect: true }), {
    get: command<string | null>('get'),
    mget: command<(string | null)[]>('mget'),
    set: command<'OK' | null>('set'),
    getdel: command<string | null>('getdel'),
    del: command<number>('del'),
    eval: command<unknown>('eval'),
  });
}

let redis: ReturnType<typeof fakeRedis>;

function service(options?: RedisCacheOptions): RedisCacheService {
  return new RedisCacheService(redis, options);
}

/** A promise the test resolves or rejects when it chooses. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('RedisCacheService', () => {
  beforeEach(() => {
    redis = fakeRedis();
  });

  describe('key namespace', () => {
    it('prefixes every key with cache: by default', async () => {
      redis.set.mockResolvedValue('OK');
      redis.get.mockResolvedValue(null);

      const cache = service();
      await cache.set('b', 'x', 60);
      await cache.get('a');

      expect(redis.set).toHaveBeenCalledWith('cache:b', '"x"', 'EX', 60);
      expect(redis.get).toHaveBeenCalledWith('cache:a');
    });

    it('takes another prefix when given one', async () => {
      redis.get.mockResolvedValue(null);

      await service({ keyPrefix: 'test:' }).get('a');

      expect(redis.get).toHaveBeenCalledWith('test:a');
    });
  });

  describe('lifetimes', () => {
    it('rounds a fraction of a second up, on every write', async () => {
      redis.set.mockResolvedValue('OK');
      const cache = service();

      await cache.set('a', 1, 0.2);
      await cache.setIfAbsent('b', 1, 1.5);

      expect(redis.set).toHaveBeenCalledWith('cache:a', '1', 'EX', 1);
      expect(redis.set).toHaveBeenCalledWith('cache:b', '1', 'EX', 2, 'NX');
    });

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
      'refuses %s before it sends or loads anything',
      async (ttlSeconds) => {
        const cache = service();
        const load = vi.fn(async () => 1);

        await expect(cache.set('a', 1, ttlSeconds)).rejects.toThrow(RangeError);
        await expect(cache.setIfAbsent('a', 1, ttlSeconds)).rejects.toThrow(RangeError);
        await expect(cache.incrementBy('a', 1, ttlSeconds)).rejects.toThrow(RangeError);
        await expect(cache.getOrSet('a', ttlSeconds, load)).rejects.toThrow(RangeError);

        expect(load).not.toHaveBeenCalled();
        for (const command of [redis.mget, redis.set, redis.eval]) {
          expect(command).not.toHaveBeenCalled();
        }
      },
    );
  });

  it('refuses to store undefined, which would read back as a broken entry', async () => {
    await expect(service().set('a', undefined, 60)).rejects.toThrow(TypeError);
    expect(redis.set).not.toHaveBeenCalled();
  });

  describe('get', () => {
    it('parses what it finds and answers undefined for a missing key', async () => {
      redis.get.mockResolvedValueOnce('{"n":1}').mockResolvedValueOnce(null);

      await expect(service().get('a')).resolves.toEqual({ n: 1 });
      await expect(service().get('b')).resolves.toBeUndefined();
    });
  });

  describe('mget', () => {
    it('reads every key in one MGET, in order, with missing keys as undefined', async () => {
      redis.mget.mockResolvedValue([null, '"x"']);

      await expect(service().mget(['a', 'b'])).resolves.toEqual([undefined, 'x']);
      expect(redis.mget).toHaveBeenCalledTimes(1);
      expect(redis.mget).toHaveBeenCalledWith(['cache:a', 'cache:b']);
    });

    it('answers an empty list without a round trip', async () => {
      await expect(service().mget([])).resolves.toEqual([]);
      expect(redis.mget).not.toHaveBeenCalled();
    });
  });

  describe('setIfAbsent', () => {
    it('claims a free key in one atomic command', async () => {
      redis.set.mockResolvedValue('OK');

      await expect(service().setIfAbsent('jti:abc', 1, 300)).resolves.toBe(true);
      // NX is what decides the race, and EX is what stops the marker leaking:
      // both belong in the same command as the write.
      expect(redis.set).toHaveBeenCalledWith('cache:jti:abc', '1', 'EX', 300, 'NX');
    });

    it('reports a key someone else already claimed', async () => {
      // Redis answers `null` when NX refuses.
      redis.set.mockResolvedValue(null);

      await expect(service().setIfAbsent('jti:abc', 1, 300)).resolves.toBe(false);
    });
  });

  describe('take', () => {
    it('reads and deletes in one command, so a ticket is redeemed once', async () => {
      redis.getdel.mockResolvedValue(JSON.stringify({ sessionId: 's-1' }));

      await expect(service().take('attach:abc')).resolves.toEqual({ sessionId: 's-1' });
      expect(redis.getdel).toHaveBeenCalledWith('cache:attach:abc');
    });

    it('answers undefined for a key that is gone', async () => {
      redis.getdel.mockResolvedValue(null);

      await expect(service().take('attach:abc')).resolves.toBeUndefined();
    });
  });

  describe('getOrSet', () => {
    it('runs the loader once for concurrent callers of one key', async () => {
      // The stampede: an entry expires while ten requests want it (for the
      // repository picker, ten paginated GitHub listings).
      redis.mget.mockResolvedValue([null, null]);
      redis.eval.mockResolvedValue(1);
      const gate = deferred<string[]>();
      const load = vi.fn(() => gate.promise);
      const cache = service();

      const callers = Array.from({ length: 10 }, () => cache.getOrSet('repos:1', 60, load));
      gate.resolve(['oppenheimer']);
      const results = await Promise.all(callers);

      expect(load).toHaveBeenCalledTimes(1);
      expect(results).toEqual(Array.from({ length: 10 }, () => ['oppenheimer']));
      expect(redis.eval).toHaveBeenCalledTimes(1);
      expect(redis.eval).toHaveBeenCalledWith(
        expect.any(String),
        2,
        'cache:repos:1',
        'cache:invalidated:repos:1',
        '["oppenheimer"]',
        60,
        '',
      );
    });

    it('serves a hit without calling the loader', async () => {
      redis.mget.mockResolvedValue(['"cached"', null]);
      const load = vi.fn(async () => 'fresh');

      await expect(service().getOrSet('k', 60, load)).resolves.toBe('cached');
      expect(load).not.toHaveBeenCalled();
      expect(redis.eval).not.toHaveBeenCalled();
    });

    it('hands a loader failure to every waiter, caches nothing, and retries next time', async () => {
      redis.mget.mockResolvedValue([null, null]);
      redis.eval.mockResolvedValue(1);
      const gate = deferred<string>();
      const load = vi.fn(() => gate.promise);
      const cache = service();

      const waiters = Promise.allSettled([
        cache.getOrSet('k', 60, load),
        cache.getOrSet('k', 60, load),
      ]);
      gate.reject(new Error('GitHub is down'));

      for (const outcome of await waiters) {
        expect(outcome).toMatchObject({
          status: 'rejected',
          reason: { message: 'GitHub is down' },
        });
      }
      expect(load).toHaveBeenCalledTimes(1);
      expect(redis.eval).not.toHaveBeenCalled();

      await expect(cache.getOrSet('k', 60, async () => 'recovered')).resolves.toBe('recovered');
    });

    it('falls back to the loader when Redis cannot be read', async () => {
      redis.mget.mockRejectedValue(new Error("Stream isn't writeable"));
      redis.eval.mockRejectedValue(new Error("Stream isn't writeable"));

      await expect(service().getOrSet('k', 60, async () => 'fresh')).resolves.toBe('fresh');
      // Whether the key was invalidated meanwhile is unknown, so nothing is stored.
      expect(redis.eval).not.toHaveBeenCalled();
    });

    it('does not fail the caller when the write is refused', async () => {
      redis.mget.mockResolvedValue([null, null]);
      redis.eval.mockRejectedValue(new Error('Command timed out'));

      await expect(service().getOrSet('k', 60, async () => 'fresh')).resolves.toBe('fresh');
    });

    it('forgets the flight once it settles, so the next miss loads again', async () => {
      redis.mget.mockResolvedValue([null, null]);
      redis.eval.mockResolvedValue(1);
      const load = vi.fn(async () => 'v');
      const cache = service();

      await cache.getOrSet('k', 60, load);
      await cache.getOrSet('k', 60, load);

      expect(load).toHaveBeenCalledTimes(2);
    });

    it('keeps separate keys separate', async () => {
      redis.mget.mockResolvedValue([null, null]);
      redis.eval.mockResolvedValue(1);
      const cache = service();

      const [a, b] = await Promise.all([
        cache.getOrSet('a', 60, async () => 'A'),
        cache.getOrSet('b', 60, async () => 'B'),
      ]);

      expect([a, b]).toEqual(['A', 'B']);
    });
  });

  it('offers no way to flush the database it shares with the queues', () => {
    expect('reset' in service()).toBe(false);
    expect('reset' in CacheService.prototype).toBe(false);
  });

  // A hit rate is only as good as what is counted: a read that is not
  // reported, or reported twice (getOrSet over get), skews it silently.
  describe('read observer', () => {
    function observed() {
      const reads: { operation: string; namespace: string; result: string }[] = [];
      return { reads, cache: service({ onRead: (read) => reads.push(read) }) };
    }

    it('reports a hit or a miss per key read, under the key’s first segment only', async () => {
      const { reads, cache } = observed();
      redis.get.mockResolvedValueOnce('1').mockResolvedValueOnce(null);
      redis.mget.mockResolvedValue(['"x"', null]);
      redis.getdel.mockResolvedValue(null);

      await cache.get('github:repos:42');
      await cache.get('github:repos:43');
      await cache.mget(['attach:t1', 'attach:t2']);
      await cache.take('attach:t3');

      expect(reads).toEqual([
        { operation: 'get', namespace: 'github', result: 'hit' },
        { operation: 'get', namespace: 'github', result: 'miss' },
        { operation: 'mget', namespace: 'attach', result: 'hit' },
        { operation: 'mget', namespace: 'attach', result: 'miss' },
        { operation: 'take', namespace: 'attach', result: 'miss' },
      ]);
    });

    it('reports getOrSet once per call: a miss, then the callers that joined it as coalesced', async () => {
      const { reads, cache } = observed();
      redis.mget.mockResolvedValue([null, null]);
      redis.eval.mockResolvedValue(1);
      const load = deferred<number>();

      const first = cache.getOrSet('repos:1', 60, () => load.promise);
      const second = cache.getOrSet('repos:1', 60, () => load.promise);
      load.resolve(7);
      await Promise.all([first, second]);

      expect(reads.map((read) => `${read.operation}:${read.result}`).sort()).toEqual([
        'getOrSet:coalesced',
        'getOrSet:miss',
      ]);
    });

    it('reports a failed read as an error and still fails it', async () => {
      const { reads, cache } = observed();
      redis.get.mockRejectedValue(new Error('down'));

      await expect(cache.get('k')).rejects.toThrow('down');
      expect(reads).toEqual([{ operation: 'get', namespace: 'k', result: 'error' }]);
    });

    it('never fails a read because the observer threw', async () => {
      redis.get.mockResolvedValue('1');
      const cache = service({
        onRead: () => {
          throw new Error('observer broke');
        },
      });

      await expect(cache.get('k')).resolves.toBe(1);
    });
  });
});
