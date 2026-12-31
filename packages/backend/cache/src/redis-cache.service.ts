import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { type BoundedEntry, CacheService } from './cache.service';
import { type CacheKey, cacheKey } from './cache-key';

/**
 * How one cached read went: the value was there (`hit`), was not (`miss`),
 * Redis failed (`error`), or a `getOrSet` joined a load already running for
 * the key (`coalesced`), which is a miss that cost no extra load.
 */
export type CacheReadResult = 'hit' | 'miss' | 'error' | 'coalesced';

/** The cache operations that read, the ones a hit rate is taken over. */
export type CacheReadOperation = 'get' | 'mget' | 'getOrSet' | 'take';

/**
 * Told about every key a read touches, so the app can count hits and misses
 * (`mget` reports once per key). `namespace` is the key's first segment, as
 * the caller wrote it (`github` for `github:repos:42`), never the whole key:
 * keys carry ids and tickets. It must not throw; a throw is swallowed.
 */
export type CacheReadObserver = (read: {
  operation: CacheReadOperation;
  namespace: string;
  result: CacheReadResult;
}) => void;

export interface RedisCacheOptions {
  /**
   * Prepended to every key, so the cache has a namespace of its own in a Redis
   * database it shares with BullMQ (`bull:*`) and the rate limiter
   * (`throttle:*`). Default `cache:`.
   */
  keyPrefix?: string;
  /** Told how each read went; absent, reads are not observed. */
  onRead?: CacheReadObserver;
}

const DEFAULT_CACHE_KEY_PREFIX = 'cache:';

/**
 * How long an invalidation is remembered (`invalidationKey`): longer than any
 * load runs, since one that outlived it would be taken for one that began after.
 */
const INVALIDATION_TTL_SECONDS = 15 * 60;

/**
 * What a load found is stored (`ARGV[1]`, for `ARGV[2]` seconds) only if the
 * key was not invalidated since the load began: `KEYS[2]` still holds the
 * stamp read then (`ARGV[3]`, empty for none).
 */
const SET_LOADED_SCRIPT = `
if (redis.call('GET', KEYS[2]) or '') ~= ARGV[3] then return 0 end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return 1
`;

const DEL_IF_EQUAL_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
return redis.call('DEL', KEYS[1])
`;

/**
 * `KEYS[1]` keeps the larger of itself and `ARGV[1]`; only a write resets the
 * TTL (`ARGV[2]` seconds). Values are JSON, and a JSON number reads as a Lua
 * number, so the stored form is the one `get` parses.
 */
const SET_MAX_SCRIPT = `
local held = redis.call('GET', KEYS[1])
if held and tonumber(held) >= tonumber(ARGV[1]) then return held end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return ARGV[1]
`;

/**
 * `KEYS[1]` grows by `ARGV[1]`; the add that creates it sets the TTL (`ARGV[2]`
 * seconds). A key with no TTL is how the script knows it is the one: a total
 * equal to what was added is also what a refund and a new spend come to.
 */
const INCREMENT_SCRIPT = `
local total = redis.call('INCRBY', KEYS[1], ARGV[1])
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return total
`;

/**
 * Stores id `ARGV[1]`'s value (`ARGV[2]`, for `ARGV[3]` seconds) at `KEYS[2]`
 * and lists the id in `KEYS[1]`, a JSON array, unless `ARGV[4]` other ids
 * listed there still have an entry. An id's entry is at `ARGV[5]` and the id.
 */
const SET_WITHIN_LIMIT_SCRIPT = `
local held = {}
for _, id in ipairs(cjson.decode(redis.call('GET', KEYS[1]) or '[]')) do
  if id ~= ARGV[1] and redis.call('EXISTS', ARGV[5] .. id) == 1 then table.insert(held, id) end
end
if #held >= tonumber(ARGV[4]) then return 0 end
table.insert(held, ARGV[1])
redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
redis.call('SET', KEYS[1], cjson.encode(held), 'EX', ARGV[3])
return 1
`;

/**
 * `CacheService` over a Redis client it is handed and does not own.
 *
 * - **The connection is the caller's.** The client is shared with other Redis
 *   users in the process, so this class never connects, configures or quits
 *   it; whoever built it closes it.
 * - **Keys are prefixed here**, per command, not with ioredis's client-level
 *   `keyPrefix`: that option would rewrite every other user's keys on the
 *   shared client too, including the rate limiter's Lua `KEYS`.
 * - **There is no flush** (see `CacheService`). If "drop the cache" is ever
 *   needed it must be `SCAN MATCH <prefix>* COUNT 500` and `UNLINK` in
 *   batches, never a flush of the whole database.
 */
export class RedisCacheService extends CacheService {
  private readonly prefix: string;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly onRead: CacheReadObserver | undefined;

  constructor(
    private readonly redis: Redis,
    options: RedisCacheOptions = {},
  ) {
    super();
    this.prefix = options.keyPrefix ?? DEFAULT_CACHE_KEY_PREFIX;
    this.onRead = options.onRead;
  }

  async get<T>(key: CacheKey<T>): Promise<T | undefined> {
    return this.observed('get', key, async () => parse<T>(await this.redis.get(this.key(key))));
  }

  /** One `MGET`; an empty list answers without a round trip. */
  async mget<T>(keys: CacheKey<T>[]): Promise<(T | undefined)[]> {
    if (keys.length === 0) return [];
    let values: (string | null)[];
    try {
      values = await this.redis.mget(keys.map((key) => this.key(key)));
    } catch (error) {
      for (const key of keys) this.report('mget', key, 'error');
      throw error;
    }
    return values.map((value, index) => {
      const parsed = parse<T>(value);
      this.report('mget', keys[index] as string, parsed === undefined ? 'miss' : 'hit');
      return parsed;
    });
  }

  async set<T>(key: CacheKey<T>, value: NoInfer<T>, ttlSeconds: number): Promise<void> {
    await this.redis.set(this.key(key), serialize(value), 'EX', expirySeconds(ttlSeconds));
  }

  /**
   * Single-flight is an in-process map of pending loads keyed by cache key; a
   * Redis lock would add a round trip to every miss to save at most one load
   * per replica.
   *
   * The entry is read with the key's invalidation stamp in one `MGET`, and
   * what the load found is stored only while that stamp stands
   * ({@link SET_LOADED_SCRIPT}), so a `del` on any replica wins over a load
   * that began before it. A failed read leaves the stamp unknown, so nothing
   * is stored after one.
   */
  async getOrSet<T>(
    key: CacheKey<T>,
    ttlSeconds: number,
    load: () => Promise<NoInfer<T>>,
  ): Promise<T> {
    const running = this.inFlight.get(key);
    if (running) {
      this.report('getOrSet', key, 'coalesced');
      return running as Promise<T>;
    }

    const expiry = expirySeconds(ttlSeconds);
    const promise = (async () => {
      let stamp: string | null | undefined;
      const cached = await this.observed('getOrSet', key, async () => {
        const [entry, invalidated] = await this.redis.mget(
          this.key(key),
          this.invalidationKey(key),
        );
        stamp = invalidated ?? null;
        return parse<T>(entry ?? null);
      }).catch(() => undefined);
      if (cached !== undefined) return cached;
      const value = await load();
      if (value !== undefined && stamp !== undefined) {
        await this.redis
          .eval(
            SET_LOADED_SCRIPT,
            2,
            this.key(key),
            this.invalidationKey(key),
            serialize(value),
            expiry,
            stamp ?? '',
          )
          .catch(() => {});
      }
      return value;
    })().finally(() => {
      // An invalidation may have let a newer load take the slot.
      if (this.inFlight.get(key) === promise) this.inFlight.delete(key);
    });

    this.inFlight.set(key, promise);
    return promise;
  }

  /** `SET key value EX ttl NX` — one round trip, and Redis decides the race. */
  async setIfAbsent<T>(key: CacheKey<T>, value: NoInfer<T>, ttlSeconds: number): Promise<boolean> {
    const stored = await this.redis.set(
      this.key(key),
      serialize(value),
      'EX',
      expirySeconds(ttlSeconds),
      'NX',
    );
    return stored === 'OK';
  }

  /** `GETDEL` — one round trip, so two redeemers cannot both read the value. */
  async take<T>(key: CacheKey<T>): Promise<T | undefined> {
    return this.observed('take', key, async () => parse<T>(await this.redis.getdel(this.key(key))));
  }

  /** One `EVAL`, so the claim cannot change hands between the compare and the delete. */
  async delIfEqual<T>(key: CacheKey<T>, value: NoInfer<T>): Promise<boolean> {
    const deleted = await this.redis.eval(DEL_IF_EQUAL_SCRIPT, 1, this.key(key), serialize(value));
    return deleted === 1;
  }

  /** One `EVAL`, so the compare and the write cannot interleave with another replica's. */
  async setMax(key: CacheKey<number>, value: number, ttlSeconds: number): Promise<number> {
    const kept = await this.redis.eval(
      SET_MAX_SCRIPT,
      1,
      this.key(key),
      serialize(value),
      expirySeconds(ttlSeconds),
    );
    return Number(kept);
  }

  /** One `EVAL`: the add and the TTL of a new key land together. */
  async incrementBy(key: CacheKey<number>, by: number, ttlSeconds: number): Promise<number> {
    const total = await this.redis.eval(
      INCREMENT_SCRIPT,
      1,
      this.key(key),
      Math.trunc(by),
      expirySeconds(ttlSeconds),
    );
    return Number(total);
  }

  /** One `EVAL`: the count and the two writes are one step. */
  async setWithinLimit(
    { index, namespace, id, limit }: BoundedEntry,
    value: unknown,
    ttlSeconds: number,
  ): Promise<boolean> {
    const stored = await this.redis.eval(
      SET_WITHIN_LIMIT_SCRIPT,
      2,
      this.key(index),
      this.key(cacheKey(namespace, id)),
      id,
      serialize(value),
      expirySeconds(ttlSeconds),
      limit,
      this.key(cacheKey(namespace, '')),
    );
    return stored === 1;
  }

  /**
   * The entry goes and the key's invalidation stamp changes in one
   * transaction. This process's own load is forgotten before it, so no caller
   * joins what is being invalidated, and again after it, for one that read the
   * old entry meanwhile.
   */
  async del(key: CacheKey<unknown>): Promise<void> {
    this.inFlight.delete(key);
    const replies = await this.redis
      .multi()
      .del(this.key(key))
      .set(this.invalidationKey(key), randomUUID(), 'EX', INVALIDATION_TTL_SECONDS)
      .exec();
    this.inFlight.delete(key);
    const failed = replies?.find(([error]) => error)?.[0];
    if (failed) throw failed;
  }

  private key(key: string): string {
    return this.prefix + key;
  }

  /**
   * Holds a new random value each time `key` is invalidated. Random, not a
   * count: a count that expired and began again could repeat one a load read.
   */
  private invalidationKey(key: string): string {
    return `${this.prefix}invalidated:${key}`;
  }

  /** Runs one read of `key` and reports whether it found a value, or failed. */
  private async observed<T>(
    operation: CacheReadOperation,
    key: string,
    read: () => Promise<T | undefined>,
  ): Promise<T | undefined> {
    let value: T | undefined;
    try {
      value = await read();
    } catch (error) {
      this.report(operation, key, 'error');
      throw error;
    }
    this.report(operation, key, value === undefined ? 'miss' : 'hit');
    return value;
  }

  private report(operation: CacheReadOperation, key: string, result: CacheReadResult): void {
    if (!this.onRead) return;
    try {
      this.onRead({ operation, namespace: cacheNamespace(key), result });
    } catch {
      // Observing a read never fails it.
    }
  }
}

/** A key's first `:`-separated segment: `github` for `github:repos:42`, the key itself when it has none. */
function cacheNamespace(key: string): string {
  const end = key.indexOf(':');
  return end === -1 ? key : key.slice(0, end);
}

/** The stored form of a value; `undefined` has none (see `CacheService`). */
function serialize(value: unknown): string {
  const serialized = JSON.stringify(value) as string | undefined;
  // allow(plain-error): a mistake of the caller in our own code; no request of a client decides what is cached
  if (serialized === undefined) throw new TypeError('undefined cannot be cached; use null');
  return serialized;
}

/**
 * Whole seconds for `EX`, a fraction rounded up. Zero, a negative or a `NaN`
 * lifetime is a caller's mistake: Redis would refuse it, and leaving it out
 * would keep the entry for ever.
 */
function expirySeconds(ttlSeconds: number): number {
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    // allow(plain-error): a mistake of the caller in our own code; no request of a client names a lifetime
    throw new RangeError(`A cache lifetime is a positive number of seconds, not ${ttlSeconds}`);
  }
  return Math.ceil(ttlSeconds);
}

/** Redis answers `null` for a missing key. */
function parse<T>(value: string | null): T | undefined {
  if (value === null) return undefined;
  return JSON.parse(value) as T;
}
