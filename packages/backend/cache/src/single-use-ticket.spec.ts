import { describe, expect, it, vi } from 'vitest';
import type { CacheService } from './cache.service';
import { issueSingleUseTicket } from './single-use-ticket';

/** A cache whose claim the test answers; minting a ticket uses nothing else of it. */
function cacheClaiming(setIfAbsent: CacheService['setIfAbsent']): CacheService {
  const unexpected = (method: string) => (): never => {
    throw new Error(`CacheService.${method} was called, and this test did not expect it`);
  };
  return {
    setIfAbsent,
    get: unexpected('get'),
    mget: unexpected('mget'),
    set: unexpected('set'),
    del: unexpected('del'),
    getOrSet: unexpected('getOrSet'),
    take: unexpected('take'),
    setMax: unexpected('setMax'),
    incrementBy: unexpected('incrementBy'),
  };
}

/**
 * A ticket buys one redemption of something worth guarding (a terminal, a
 * screen): it is claimed atomically under its prefix, never overwritten, and
 * a refused claim mints nothing the caller could hand out.
 */
describe('issueSingleUseTicket', () => {
  it('claims an unguessable, URL-safe key under the prefix, for the TTL', async () => {
    const setIfAbsent = vi.fn<CacheService['setIfAbsent']>(async () => true);
    const cache = cacheClaiming(setIfAbsent);

    const issued = await issueSingleUseTicket(cache, 'desktop:', { hostId: 'h' }, 60);

    expect(issued?.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setIfAbsent).toHaveBeenCalledWith(`desktop:${issued?.ticket}`, { hostId: 'h' }, 60);
    expect(issued?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 59_000);
  });

  it('answers null when the store refuses the claim', async () => {
    const cache = cacheClaiming(async () => false);

    await expect(issueSingleUseTicket(cache, 'attach:', {}, 60)).resolves.toBeNull();
  });
});
