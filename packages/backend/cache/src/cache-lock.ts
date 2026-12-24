import { randomUUID } from 'node:crypto';
import type { CacheService } from './cache.service';
import type { CacheKey } from './cache-key';

/** A lock this process took with {@link acquireLock}. */
export interface CacheLock {
  /**
   * Frees the lock if it is still this holder's. One that lapsed and was
   * taken by someone else is left alone. Never rejects: a lock that could not
   * be freed lapses with its TTL, and the work it covered is already done.
   */
  release(): Promise<void>;
}

/**
 * Take the lock at `key`, or answer `null` when someone holds it. `ttlSeconds`
 * bounds how long a holder that died keeps it, so it must outlast the work:
 * past it another caller may hold the lock at the same time, and a write that
 * must not be lost is still conditional on what was read.
 *
 * The first thing to do under it is to read again what the lock protects: the
 * last holder may have finished between that read and this call.
 */
export async function acquireLock(
  cache: CacheService,
  key: CacheKey<string>,
  ttlSeconds: number,
): Promise<CacheLock | null> {
  const holder = randomUUID();
  if (!(await cache.setIfAbsent(key, holder, ttlSeconds))) return null;
  return {
    release: async () => {
      await cache.delIfEqual(key, holder).catch(() => false);
    },
  };
}
