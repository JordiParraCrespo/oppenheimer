import type { CacheKey } from './cache-key';

/** An entry that takes one of a bounded number of places, for `setWithinLimit`. */
export interface BoundedEntry {
  /** The ids that hold a place, as a JSON array; one whose entry is gone holds none. */
  index: CacheKey<string[]>;
  /** Every id's entry is at `cacheKey(namespace, id)`. */
  namespace: string;
  id: string;
  limit: number;
}

/**
 * The cache port. Values are JSON; a key is made with `cacheKey` by the module
 * that owns the entry, and the implementation namespaces it (see
 * `RedisCacheService`), so a caller writes `attach:<ticket>`, never
 * `cache:attach:<ticket>`. `undefined` is not a value: it is what a miss
 * answers. `null` is one, and is how an absence is remembered.
 *
 * Every lifetime is in seconds, required and positive; a fraction rounds up.
 *
 * Three uses share it, and an entry belongs to one:
 *
 * - **cache-aside**, a copy of something kept elsewhere: `getOrSet` (or `get`,
 *   `mget`, `set`), invalidated with `del`;
 * - **claims**, worth one winner: `setIfAbsent`, `take`, `delIfEqual`, and
 *   over them `issueSingleUseTicket` and `acquireLock`;
 * - **counters**: `setMax`, `incrementBy`, `setWithinLimit`.
 *
 * There is deliberately no `reset()`/flush: the cache shares its Redis database
 * with BullMQ and the rate limiter, so "empty the cache" is one mistake away
 * from "empty every queue".
 */
export abstract class CacheService {
  abstract get<T>(key: CacheKey<T>): Promise<T | undefined>;

  /**
   * Read several keys in one round trip, answering in the order asked, with
   * `undefined` for each key that is missing.
   */
  abstract mget<T>(keys: CacheKey<T>[]): Promise<(T | undefined)[]>;

  abstract set<T>(key: CacheKey<T>, value: NoInfer<T>, ttlSeconds: number): Promise<void>;

  /**
   * Invalidate `key`: drop the entry, and keep any `getOrSet` load of it that
   * is already running, on any replica, from caching what it read before now.
   * On this replica the next caller loads afresh; on another, one that joins
   * such a load still gets its answer, until that load ends.
   */
  abstract del(key: CacheKey<unknown>): Promise<void>;

  /**
   * Answer the cached value, or run `load`, cache its result for `ttlSeconds`
   * and answer that.
   *
   * Concurrent callers for the same key share one `load` (single-flight), so an
   * entry that expires under load costs one recomputation, not one per request.
   * The guarantee is per process: with R replicas, at most R loads per expiry.
   * So `load` never closes over one caller's `AbortSignal`: aborting it would
   * fail the others. A caller that may give up stops waiting for the answer.
   *
   * A cache that is down never fails the caller: a failed read falls through
   * to `load`, and a failed write is ignored. A `load` that throws is not
   * cached; every waiter gets the error and the next call tries again. A `load`
   * that finds nothing answers `null` to have that remembered, or `undefined`
   * to be asked again.
   */
  abstract getOrSet<T>(
    key: CacheKey<T>,
    ttlSeconds: number,
    load: () => Promise<NoInfer<T>>,
  ): Promise<T>;

  /**
   * Store `value` only if `key` does not exist yet, and report whether this
   * call is the one that stored it.
   *
   * This is the single-use primitive: `get`-then-`set` is two round trips that
   * two callers can both win, so anything that must happen exactly once — a
   * one-shot credential, a replay guard — cannot be built on it. The
   * implementation does it in one atomic command.
   */
  abstract setIfAbsent<T>(
    key: CacheKey<T>,
    value: NoInfer<T>,
    ttlSeconds: number,
  ): Promise<boolean>;

  /**
   * Read `key` and delete it in the same command, answering the value that was
   * there or `undefined`.
   *
   * This is the other single-use primitive, the consumer's half of
   * `setIfAbsent`: a ticket that is read and then deleted in two round trips can
   * be redeemed twice by two sockets racing on it, and a ticket is worth exactly
   * one redemption.
   */
  abstract take<T>(key: CacheKey<T>): Promise<T | undefined>;

  /**
   * Delete `key` only while it holds `value`, in one atomic command, and
   * report whether it did. It is how a claim is given back (`acquireLock`): a
   * plain delete by a holder whose claim had lapsed would free the next one's.
   */
  abstract delIfEqual<T>(key: CacheKey<T>, value: NoInfer<T>): Promise<boolean>;

  /**
   * Keep the larger of the number stored at `key` and `value`, and answer the
   * one kept, in one atomic command. Only a larger value resets the TTL.
   *
   * This is the "only ever lengthen" primitive: a `get`, compare and `set` is
   * three steps another replica can interleave with, and the shorter value then
   * wins. It is what keeps a rate-limit pause from being cut short
   * (`@oppenheimer/backend-core`'s `UpstreamPause`).
   */
  abstract setMax(key: CacheKey<number>, value: number, ttlSeconds: number): Promise<number>;

  /**
   * Add `by` to the number at `key` and answer the sum, in one atomic
   * command; the add that creates the key sets its TTL, and no later one moves
   * it. Several replicas spending from one budget
   * (`@oppenheimer/backend-core`'s `UpstreamBudget`) each see the total, never
   * a count another replica's add overwrote.
   */
  abstract incrementBy(key: CacheKey<number>, by: number, ttlSeconds: number): Promise<number>;

  /**
   * Store `value` at `entry`'s key and list its id in the index, unless
   * `entry.limit` other ids there still have an entry; report whether it was
   * stored. One atomic command, so writers racing for the last place cannot
   * both take it, and the other entries are only counted, never read. An id
   * already listed takes no second place. Every write under one
   * index uses the same `ttlSeconds`: the index lives as long as the last write
   * asked, so a shorter one would forget entries that still stand.
   */
  abstract setWithinLimit(
    entry: BoundedEntry,
    value: unknown,
    ttlSeconds: number,
  ): Promise<boolean>;
}
