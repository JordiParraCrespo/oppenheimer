import { acquireLock, cacheKey, RedisCacheService } from '@oppenheimer/backend-cache';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import Redis from 'ioredis';
import type { StartedTestContainer } from 'testcontainers';
import { testId } from '../../__tests__/ids.spec-support';
import { usePrivateRedis } from '../../__tests__/integration-services';
import {
  CacheParkedFileAdapter,
  STAGED_FILES_PER_OWNER,
} from '../../links/infrastructure/cache-parked-file.adapter';

/**
 * `RedisCacheService` against a real Redis, as the API runs it: two replicas,
 * each its own service over its own connection. What an invalidation, an
 * expiry, an absent answer and a race between replicas do to a cached value,
 * and what each costs in Redis commands. The unit spec beside the package
 * covers what one process does with each reply.
 *
 * The server is this file's own: the command counts are server-wide.
 */
describe('Cache consistency across replicas (integration)', () => {
  let container: StartedTestContainer;
  let clientA: Redis;
  let clientB: Redis;
  let replicaA: RedisCacheService;
  let replicaB: RedisCacheService;

  const listing = cacheKey<string>('github:pulls:open-graph:installation:1:2');

  beforeAll(async () => {
    container = await usePrivateRedis();
    const at = { host: container.getHost(), port: container.getMappedPort(6379) };
    clientA = new Redis(at);
    clientB = new Redis(at);
  }, 120_000);

  beforeEach(async () => {
    await clientA.flushall();
    replicaA = new RedisCacheService(clientA);
    replicaB = new RedisCacheService(clientB);
  });

  afterAll(async () => {
    clientA?.disconnect();
    clientB?.disconnect();
    await container?.stop();
  });

  /** A load the test finishes when it chooses, and the moment it began. */
  function gatedLoad<T>() {
    let finish!: (value: T) => void;
    let began!: () => void;
    const started = new Promise<void>((resolve) => {
      began = resolve;
    });
    const answer = new Promise<T>((resolve) => {
      finish = resolve;
    });
    const load = vi.fn(() => {
      began();
      return answer;
    });
    return { load, started, finish };
  }

  /** The commands Redis ran for `work`, by name; what a script calls is counted too. */
  async function commandsOf(work: () => Promise<unknown>): Promise<Record<string, number>> {
    await clientA.config('RESETSTAT');
    await work();
    const stats = await clientA.info('commandstats');
    const counts: Record<string, number> = {};
    for (const [, name, calls] of stats.matchAll(/cmdstat_([^:]+):calls=(\d+)/g)) {
      if (!/^(info|config|select|client|command)/.test(name)) counts[name] = Number(calls);
    }
    return counts;
  }

  describe('invalidation', () => {
    it('never caches what a load on another replica read before the invalidation', async () => {
      const old = gatedLoad<string>();
      const reading = replicaA.getOrSet(listing, 30, old.load);
      await old.started;

      await replicaB.del(listing);
      old.finish('before the merge');
      await reading;

      await expect(replicaB.get(listing)).resolves.toBeUndefined();
      await expect(replicaB.getOrSet(listing, 30, async () => 'after the merge')).resolves.toBe(
        'after the merge',
      );
    });

    it('never hands a caller that comes after it a load that began before it', async () => {
      const old = gatedLoad<string>();
      const before = replicaA.getOrSet(listing, 30, old.load);
      await old.started;

      await replicaA.del(listing);
      const after = replicaA.getOrSet(listing, 30, async () => 'after the merge');
      await expect(Promise.race([after, stalled()])).resolves.toBe('after the merge');

      old.finish('before the merge');
      await expect(before).resolves.toBe('before the merge');
      await expect(replicaB.get(listing)).resolves.toBe('after the merge');
    });

    it('lets a load that began after the invalidation be cached', async () => {
      await replicaB.del(listing);

      await replicaA.getOrSet(listing, 30, async () => 'fresh');

      await expect(replicaB.get(listing)).resolves.toBe('fresh');
      expect(await clientA.ttl(`cache:${listing}`)).toBeGreaterThan(25);
    });

    it('leaves the loads of other keys alone', async () => {
      const other = cacheKey<string>('github:pulls:open-graph:installation:1:3');
      const running = gatedLoad<string>();
      const reading = replicaA.getOrSet(other, 30, running.load);
      await running.started;

      await replicaA.del(listing);
      running.finish('kept');
      await reading;

      await expect(replicaB.get(other)).resolves.toBe('kept');
    });
  });

  describe('loading', () => {
    it('loads once per replica however many callers miss at once, and then not at all', async () => {
      const loadA = vi.fn(async () => 'v');
      const loadB = vi.fn(async () => 'v');
      const burst = () =>
        Promise.all([
          ...Array.from({ length: 50 }, () => replicaA.getOrSet(listing, 30, loadA)),
          ...Array.from({ length: 50 }, () => replicaB.getOrSet(listing, 30, loadB)),
        ]);

      await expect(burst()).resolves.toEqual(Array.from({ length: 100 }, () => 'v'));
      expect(loadA.mock.calls.length + loadB.mock.calls.length).toBeLessThanOrEqual(2);

      loadA.mockClear();
      loadB.mockClear();
      await burst();
      expect(loadA).not.toHaveBeenCalled();
      expect(loadB).not.toHaveBeenCalled();
    });

    it('loads again once the entry expires', async () => {
      await replicaA.getOrSet(listing, 1, async () => 'first');
      await expect(replicaB.getOrSet(listing, 1, async () => 'second')).resolves.toBe('first');

      await vi.waitFor(async () => expect(await clientA.exists(`cache:${listing}`)).toBe(0), 3_000);

      await expect(replicaB.getOrSet(listing, 1, async () => 'second')).resolves.toBe('second');
    });

    it('keeps null as an answer, so a known absence is not looked up again', async () => {
      const absent = cacheKey<string | null>('slack:name:bucket:U1');
      const load = vi.fn(async () => null);

      await expect(replicaA.getOrSet(absent, 30, load)).resolves.toBeNull();
      await expect(replicaB.getOrSet(absent, 30, load)).resolves.toBeNull();

      expect(load).toHaveBeenCalledTimes(1);
    });

    it('keeps nothing for undefined, which reads as a miss rather than as a broken entry', async () => {
      const nothing = cacheKey<string | undefined>('slack:name:bucket:U2');

      await expect(replicaA.getOrSet(nothing, 30, async () => undefined)).resolves.toBeUndefined();

      expect(await clientA.exists(`cache:${nothing}`)).toBe(0);
      await expect(replicaB.get(nothing)).resolves.toBeUndefined();
    });
  });

  describe('counters', () => {
    const budget = cacheKey<number>('upstream:budget:gmail:user:1:29000000');

    it('counts every add of two replicas racing on one key', async () => {
      const sums = await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          (i % 2 ? replicaA : replicaB).incrementBy(budget, 1, 60),
        ),
      );

      expect([...sums].sort((a, b) => a - b)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    });

    it('keeps the larger of two values whole, past fourteen digits', async () => {
      const largest = Number.MAX_SAFE_INTEGER;
      await replicaA.setMax(budget, largest, 60);

      await expect(replicaB.setMax(budget, 1, 60)).resolves.toBe(largest);
    });

    it('never moves the end of the window, even when the total comes back to what was added', async () => {
      await replicaA.incrementBy(budget, 5, 60);
      await replicaA.incrementBy(budget, -5, 600);
      await replicaB.incrementBy(budget, 5, 600);

      expect(await clientA.ttl(`cache:${budget}`)).toBeLessThanOrEqual(60);
    });
  });

  describe('locks', () => {
    const lock = cacheKey<string>('github:user-grant:refresh:ana');

    it('gives a lock to one of two replicas, and to the next once it is freed', async () => {
      const taken = await Promise.all([
        acquireLock(replicaA, lock, 30),
        acquireLock(replicaB, lock, 30),
      ]);

      expect(taken.filter(Boolean)).toHaveLength(1);
      await taken.find(Boolean)?.release();
      await expect(acquireLock(replicaB, lock, 30)).resolves.not.toBeNull();
    });

    it('never frees a lock that lapsed and is someone else’s now', async () => {
      const slow = await acquireLock(replicaA, lock, 1);
      await vi.waitFor(async () => expect(await clientA.exists(`cache:${lock}`)).toBe(0), 3_000);
      const next = await acquireLock(replicaB, lock, 30);
      expect(next).not.toBeNull();

      await slow?.release();

      await expect(acquireLock(replicaA, lock, 30)).resolves.toBeNull();
    });
  });

  describe('staged uploads', () => {
    const owner = {
      organizationId: testId<OrganizationId>('org-1'),
      userId: testId<UserId>('user-1'),
    };
    const png = (byte: number, size = 3) => ({
      ...owner,
      mediaType: 'image/png' as const,
      data: Buffer.alloc(size, byte),
    });

    it('holds one person to the cap when their uploads land on two replicas at once', async () => {
      const [a, b] = [new CacheParkedFileAdapter(replicaA), new CacheParkedFileAdapter(replicaB)];

      const staged = await Promise.all(
        Array.from({ length: STAGED_FILES_PER_OWNER * 2 }, (_, i) => (i % 2 ? a : b).stage(png(i))),
      );

      expect(staged.filter(Boolean)).toHaveLength(STAGED_FILES_PER_OWNER);
      const held = (await clientA.keys('cache:session-image:staged:*')).length;
      expect(held).toBe(STAGED_FILES_PER_OWNER);
    });

    it('frees the place of a file that is gone', async () => {
      const store = new CacheParkedFileAdapter(replicaA);
      const ids: (string | undefined)[] = [];
      for (let i = 0; i < STAGED_FILES_PER_OWNER; i += 1) ids.push(await store.stage(png(i)));
      await expect(store.stage(png(99))).resolves.toBeUndefined();

      await clientA.del(`cache:session-image:staged:${ids[0]}`);

      await expect(store.stage(png(99))).resolves.toBeDefined();
      // The index keeps the form the last release reads: a JSON array of ids.
      const index = await clientA.get('cache:session-image:owner:org-1:user-1');
      expect(JSON.parse(index ?? '')).toHaveLength(STAGED_FILES_PER_OWNER);
    });

    it('does not read back the files already waiting to count them', async () => {
      const store = new CacheParkedFileAdapter(replicaA);
      for (let i = 0; i < STAGED_FILES_PER_OWNER - 1; i += 1) await store.stage(png(i, 100_000));

      const sent = async () =>
        Number(/total_net_output_bytes:(\d+)/.exec(await clientA.info('stats'))?.[1]);
      const before = await sent();
      await store.stage(png(99, 100_000));

      // The replies to one upload, not the nine files (over a megabyte) beside it.
      expect((await sent()) - before).toBeLessThan(50_000);
    });
  });

  it('costs one round trip a hit and two a miss, and one an invalidation', async () => {
    const miss = await commandsOf(() => replicaA.getOrSet(listing, 30, async () => 'v'));
    const hit = await commandsOf(() => replicaA.getOrSet(listing, 30, async () => 'v'));
    const invalidation = await commandsOf(() => replicaA.del(listing));

    // `eval` runs its `get` and `set` inside Redis, on the one round trip.
    expect(miss).toEqual({ mget: 1, eval: 1, get: 1, set: 1 });
    expect(hit).toEqual({ mget: 1 });
    expect(invalidation).toEqual({ multi: 1, del: 1, set: 1, exec: 1 });
  });
});

/** Settles late, so a caller stuck behind a load that never ends fails the assertion, not the run. */
function stalled(): Promise<string> {
  return new Promise((resolve) => setTimeout(() => resolve('stalled'), 1_000));
}
