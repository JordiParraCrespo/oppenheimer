import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { redisFake } from '../../__tests__/store-fakes.spec-support';

const findUserById = vi.fn();
const deleteSessions = vi.fn();
const findMany = vi.fn();

vi.mock('../infrastructure/better-auth.config', () => ({
  auth: {
    get $context() {
      return Promise.resolve({
        internalAdapter: { findUserById, deleteSessions },
        adapter: { findMany },
      });
    },
  },
}));

import {
  bindSessionStore,
  sessionStoreKey,
} from '../infrastructure/better-auth-secondary-storage.adapter';
import { BetterAuthSessionCacheAdapter } from '../infrastructure/better-auth-session-cache.adapter';

const NOW = Time.fromDate(new Date('2026-12-22T12:00:00Z'));
const AN_HOUR_ON = NOW.add(Duration.hours(1));

/** A Redis stand-in keyed as the store keys it. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    client: redisFake({
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: string, ..._expiry: [mode?: 'EX', ttl?: number]) => {
        store.set(key, value);
        return 'OK';
      }),
      /** `sessionStore.replace`: only over the copy that was read; one that changed is dropped. */
      eval: vi.fn(
        async (_script: string, _keys: number, key: string, ...args: [string, string, number]) => {
          const [read, value] = args;
          if (!store.has(key)) return 0;
          if (store.get(key) !== read) {
            store.delete(key);
            return 0;
          }
          store.set(key, value);
          return 1;
        },
      ),
      del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    }),
  };
}

const row = (token: string, overrides: Record<string, unknown> = {}) => ({
  id: `id-${token}`,
  token,
  userId: 'user-1',
  activeOrganizationId: 'org-new',
  expiresAt: AN_HOUR_ON.toDate(),
  ...overrides,
});

describe('BetterAuthSessionCacheAdapter', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let binding: { onApplicationShutdown(): void };
  const adapter = new BetterAuthSessionCacheAdapter(new FakeClock(NOW));

  const cache = (token: string, value: unknown) =>
    redis.store.set(sessionStoreKey(token), JSON.stringify(value));
  const cached = (token: string) => {
    const raw = redis.store.get(sessionStoreKey(token));
    return raw ? JSON.parse(raw) : undefined;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    redis = fakeRedis();
    binding = bindSessionStore(redis.client);
    findUserById.mockResolvedValue({ id: 'user-1', name: 'New Name', isActive: false });
    findMany.mockResolvedValue([row('cached'), row('uncached')]);
  });

  afterEach(() => binding.onApplicationShutdown());

  describe('refreshUser', () => {
    it('rewrites each cached session from the database rows and the user', async () => {
      cache('cached', {
        session: row('cached', { activeOrganizationId: 'org-old' }),
        user: { id: 'user-1', name: 'Old Name', isActive: true },
      });

      await adapter.refreshUser(testId('user-1'));

      expect(cached('cached')).toMatchObject({
        session: { token: 'cached', activeOrganizationId: 'org-new' },
        user: { name: 'New Name', isActive: false },
      });
      // A TTL that runs out with the session.
      expect(redis.client.eval.mock.calls[0]?.[5]).toBe(3600);
    });

    it('keeps a copy for the whole seconds its session has left, and none past its end', async () => {
      const left = { whole: 1_000, fraction: 1_999, last: 999, ended: 0 };
      const rows = Object.entries(left).map(([token, ms]) =>
        row(token, { expiresAt: NOW.add(Duration.milliseconds(ms)).toDate() }),
      );
      for (const session of rows) cache(session.token, { session, user: {} });
      findMany.mockResolvedValue(rows);

      await adapter.refreshUser(testId('user-1'));

      const kept = redis.client.eval.mock.calls.map(([, , key, , , ttl]) => ({ key, ttl }));
      // Seconds, rounded down: a copy never outlives its session.
      expect(kept).toEqual([
        { key: sessionStoreKey('whole'), ttl: 1 },
        { key: sessionStoreKey('fraction'), ttl: 1 },
      ]);
      expect(cached('last')).toBeUndefined();
      expect(cached('ended')).toBeUndefined();
    });

    it('leaves a session with no cached copy alone: it already answers from the database', async () => {
      await adapter.refreshUser(testId('user-1'));

      expect(cached('uncached')).toBeUndefined();
      expect(redis.client.eval).not.toHaveBeenCalled();
      // Nothing to rewrite, so the rows are read once, to look for the copies.
      expect(findMany).toHaveBeenCalledTimes(1);
    });

    it('evicts a copy it cannot rewrite rather than leave it stale', async () => {
      cache('cached', { session: row('cached'), user: { id: 'user-1' } });
      redis.client.eval.mockRejectedValueOnce(new Error('OOM'));

      await adapter.refreshUser(testId('user-1'));

      expect(cached('cached')).toBeUndefined();
    });

    it('fails loudly when Redis can do neither', async () => {
      cache('cached', { session: row('cached'), user: { id: 'user-1' } });
      redis.client.eval.mockRejectedValueOnce(new Error('down'));
      redis.client.del.mockRejectedValueOnce(new Error('down'));

      await expect(adapter.refreshUser(testId('user-1'))).rejects.toThrow('down');
    });

    it('evicts every copy when the user no longer exists', async () => {
      findUserById.mockResolvedValue(null);
      cache('cached', { session: row('cached'), user: { id: 'user-1' } });

      await adapter.refreshUser(testId('user-1'));

      expect(cached('cached')).toBeUndefined();
    });
  });

  describe('evictUser', () => {
    it('drops the copies of the rows and of everything Better Auth indexed, not the rows', async () => {
      cache('cached', { session: row('cached') });
      cache('signed-in-since', { session: row('signed-in-since') });
      redis.store.set(
        sessionStoreKey('active-sessions-user-1'),
        JSON.stringify([{ token: 'signed-in-since', expiresAt: AN_HOUR_ON.toEpochMilliseconds() }]),
      );

      await adapter.evictUser(testId('user-1'));

      expect(cached('cached')).toBeUndefined();
      expect(cached('signed-in-since')).toBeUndefined();
      expect(redis.store.size).toBe(0);
      expect(deleteSessions).not.toHaveBeenCalled();
    });

    it('fails loudly when a copy cannot be dropped', async () => {
      redis.client.del.mockRejectedValue(new Error('down'));

      await expect(adapter.evictUser(testId('user-1'))).rejects.toThrow('down');
    });
  });

  describe('revokeOtherSessions', () => {
    it('revokes every session in the database but the current one', async () => {
      findMany.mockResolvedValue([row('current'), row('legacy'), row('other')]);

      await adapter.revokeOtherSessions(testId('user-1'), 'id-current');

      expect(deleteSessions).toHaveBeenCalledWith(['legacy', 'other']);
    });

    it('asks nothing of Better Auth when there are no others', async () => {
      findMany.mockResolvedValue([row('current')]);

      await adapter.revokeOtherSessions(testId('user-1'), 'id-current');

      expect(deleteSessions).not.toHaveBeenCalled();
    });
  });
});
