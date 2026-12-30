# @oppenheimer/backend-cache

Redis cache abstraction for the NestJS API, backed by
[`ioredis`](https://github.com/redis/ioredis).

## What's inside

- `CacheService` — abstract cache contract (the DI token consumers depend on),
  in three groups that are never mixed on one key:
  - cache-aside: `get`, `mget`, `set`, `del`, `getOrSet`;
  - claims (tickets, locks, replay markers): `setIfAbsent`, `take`, `delIfEqual`;
  - counters: `setMax`, `incrementBy`, `setWithinLimit`.
- `cacheKey<T>(namespace, ...parts)` — builds a key and ties it to the type it
  holds, so a write of another type does not compile.
- `acquireLock` and `issueSingleUseTicket` — the two uses of a claim.
- `RedisCacheService` — the concrete `ioredis`-backed implementation.
- `CacheModule` — a global NestJS module that binds `CacheService` to
  `RedisCacheService` over a client the app hands it (`registerAsync`).

This follows the project's **pluggable service** pattern: depend on the abstract
`CacheService`, and the module decides the implementation.

## Behaviour worth knowing

- **The package never owns the connection.** `CacheModule` is given an ioredis
  client and never builds, configures or quits it. In `apps/api` that client is
  `REDIS_CLIENT`, the fail-fast command connection `RedisModule` shares with the
  rate limiter and the health probe, and closes on shutdown.
- **Keys are namespaced.** Every key is written under a prefix (`cache:` by
  default), applied per command inside the service. Callers pass their own key
  (`attach:<ticket>`), and the cache stays apart from BullMQ's `bull:*` and the
  throttler's `throttle:*` in the same database. ioredis's client-level
  `keyPrefix` is not used: on a shared client it would rewrite everyone's keys.
- **No flush.** There is no `reset()`: the database also holds queued jobs and
  rate-limit counters. If dropping the cache is ever needed, it is
  `SCAN MATCH cache:* COUNT 500` plus `UNLINK` in batches, never a flush of the
  whole database.
- **`getOrSet` is single-flight per process.** Concurrent callers for one key
  share one loader call, so an expiring entry costs at most one load per
  replica. A failed Redis read falls through to the loader and stores nothing, a
  failed write is ignored, and a loader error is never cached.
- **An invalidation beats a load already running, on every replica.** `del`
  removes the entry and leaves a stamp at `cache:invalidated:<key>` for 15
  minutes; `getOrSet` reads the entry and the stamp in one `MGET` and stores its
  load, in one script, only if the stamp has not changed. A caller on another
  replica that joined the load before the invalidation still gets its answer,
  once; it is never cached.
- **Every write has a lifetime, in seconds.** A fraction is rounded up; zero, a
  negative or a non-number throws before anything is sent.
- **Values are JSON.** `null` is a value, so "there is none" can be cached;
  `undefined` is what a miss answers, and writing it throws.
- **A lock is freed only by its holder.** `acquireLock` answers `null` when it is
  taken, throws when Redis is down, and its `release` never throws nor frees a
  lock that lapsed and is someone else's now.
- **`mget`** reads many keys in one `MGET`, answering `undefined` for each
  missing one.
- **Reads can be observed.** `onRead` is told how each key read went (`hit`,
  `miss`, `error`, or `coalesced` for a `getOrSet` that joined a running
  load), with the operation and the key's first segment as its `namespace`,
  never the key. The package has no metrics dependency; `apps/api` counts
  them as `cache_reads_total` (`CacheReadMetricsAdapter`). An observer that
  throws never fails the read.

## Usage

```ts
// app.module.ts
import { CacheModule } from '@oppenheimer/backend-cache';
import type Redis from 'ioredis';

@Module({
  imports: [
    CacheModule.registerAsync({
      inject: [REDIS_CLIENT],
      useFactory: (client: Redis) => ({ client, keyPrefix: 'cache:' }),
    }),
  ],
})
export class AppModule {}

// a consumer
import { CacheService, cacheKey } from '@oppenheimer/backend-cache';

constructor(private readonly cache: CacheService) {}

const repositories = await this.cache.getOrSet(
  cacheKey<GithubRepository[]>('github:repositories', id),
  REPOSITORIES_TTL_SECONDS,
  () => this.github.listInstallationRepositories(id),
);
```

## Scripts

```bash
pnpm build   # tsc -> dist
pnpm dev     # tsc --watch
pnpm test    # vitest
```

## Consumed by

`apps/api`.
