import { describe, expect, it, vi } from 'vitest';
import type { CacheService } from './cache.service';
import { cacheKey } from './cache-key';
import { issueSingleUseTicket } from './single-use-ticket';

/**
 * A ticket buys one redemption of something worth guarding (a terminal, a
 * screen): it is claimed atomically under its key, never overwritten, and
 * a refused claim mints nothing the caller could hand out.
 */
describe('issueSingleUseTicket', () => {
  const desktopKey = (ticket: string) => cacheKey<{ hostId: string }>('desktop', ticket);

  it('claims an unguessable, URL-safe ticket under its owner’s key, for the TTL', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T12:00:00Z') });
    const setIfAbsent = vi.fn().mockResolvedValue(true);
    const cache = { setIfAbsent } as unknown as CacheService;

    const issued = await issueSingleUseTicket(cache, desktopKey, { hostId: 'h' }, 60).finally(() =>
      vi.useRealTimers(),
    );

    expect(issued?.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setIfAbsent).toHaveBeenCalledWith(`desktop:${issued?.ticket}`, { hostId: 'h' }, 60);
    // The same sixty seconds the entry is kept for.
    expect(issued?.expiresAt).toEqual(new Date('2026-12-22T12:01:00Z'));
  });

  it('answers null when the store refuses the claim', async () => {
    const cache = { setIfAbsent: vi.fn().mockResolvedValue(false) } as unknown as CacheService;

    await expect(issueSingleUseTicket(cache, desktopKey, { hostId: 'h' }, 60)).resolves.toBeNull();
  });
});
