import { Logger } from '@nestjs/common';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { testId } from '../../__tests__/ids.spec-support';
import { DelegatedSessionAdapter } from '../infrastructure/delegated-session.adapter';

interface SessionRow {
  token: string;
  userId: UserId;
  userAgent: string;
  createdAt: Date;
  expiresAt: Date;
  delegated: boolean;
  delegatedCredentialId?: string | null;
}

/** Rows the fake adapter has "persisted", newest last. */
let rows: SessionRow[] = [];

const createSession = vi.fn();
const listSessions = vi.fn();
const deleteSessions = vi.fn();

vi.mock('../infrastructure/better-auth.config', () => ({
  auth: {
    get $context() {
      return Promise.resolve({
        internalAdapter: { createSession, listSessions, deleteSessions },
      });
    },
  },
}));

const START = Time.fromDate(new Date('2027-01-01T12:00:00.000Z'));
/** Moved by the tests: what the fake adapter dates its rows by, and the service reads. */
let clock = new FakeClock(START);

/**
 * Reproduces Better Auth 1.6.25's `internalAdapter.createSession` precedence
 * rather than echoing back what it was handed: it spreads the override, writes
 * its own `expiresAt` over it (24 hours with `dontRememberMe`), and re-applies
 * the override only when `overrideAll` is true. An echoing mock passed while
 * production persisted day-long rows (issue #122), so this one applies the same
 * order, including the additional-field defaults (`delegated: false`) that land
 * after the override.
 */
function fakeAdapter() {
  let minted = 0;
  createSession.mockImplementation(
    async (
      userId: UserId,
      dontRememberMe?: boolean,
      override?: Record<string, unknown>,
      overrideAll?: boolean,
    ) => {
      const { id: _id, ...rest } = override ?? {};
      const row = {
        userAgent: '',
        ...rest,
        expiresAt: clock
          .now()
          .add(Duration.days(dontRememberMe ? 1 : 7))
          .toDate(),
        userId,
        token: `session-token-${++minted}`,
        createdAt: clock.now().toDate(),
        delegated: false,
        ...(overrideAll ? rest : {}),
      } as SessionRow;
      rows.push(row);
      return row;
    },
  );

  listSessions.mockImplementation(
    async (userId: UserId, options?: { onlyActiveSessions?: boolean }) =>
      rows.filter(
        (row) =>
          row.userId === userId &&
          (!options?.onlyActiveSessions || row.expiresAt > clock.now().toDate()),
      ),
  );

  deleteSessions.mockImplementation(async (tokens: string[]) => {
    rows = rows.filter((row) => !tokens.includes(row.token));
  });
}

const OPTIONS = {
  credentialId: 'cred-1',
  userId: testId<UserId>('user-1'),
  label: 'oppenheimer-api-token/abc',
};

/** The nine minutes between a session being minted and its cache entry expiring. */
const CACHED_FOR = Duration.minutes(9);

/** The row the adapter persisted for a token, as it would be read back. */
function rowFor(token: string | null): SessionRow {
  const row = rows.find((candidate) => candidate.token === token);
  if (!row) throw new Error(`No session row was persisted for ${token}`);
  return row;
}

describe('DelegatedSessionAdapter', () => {
  let cache: ReturnType<typeof memoryCacheFake>;
  let service: DelegatedSessionAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    rows = [];
    clock = new FakeClock(START);
    fakeAdapter();
    cache = memoryCacheFake();
    service = new DelegatedSessionAdapter(cache, clock);
  });

  it('mints once and serves the rest from cache', async () => {
    const first = await service.resolveSessionToken(OPTIONS);
    const second = await service.resolveSessionToken(OPTIONS);

    expect(first).toBe('session-token-1');
    expect(second).toBe('session-token-1');
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('answers a cached session in one round trip', async () => {
    // Regression: the user's generation, then the entry keyed by it — two
    // sequential Redis reads on every scoped request.
    await service.resolveSessionToken(OPTIONS);
    vi.clearAllMocks();

    expect(await service.resolveSessionToken(OPTIONS)).toBe('session-token-1');
    expect(cache.mget).toHaveBeenCalledTimes(1);
    expect(cache.mget).toHaveBeenCalledWith([
      'delegated-session:cred-1',
      'delegated-session-generation:user-1',
    ]);
    expect(cache.get).not.toHaveBeenCalled();
  });

  it('treats an entry minted under an older generation as a miss', async () => {
    await service.resolveSessionToken(OPTIONS);
    await cache.set('delegated-session-generation:user-1', 'rotated-elsewhere');

    expect(await service.resolveSessionToken(OPTIONS)).toBe('session-token-2');
    await expect(cache.get('delegated-session:cred-1')).resolves.toEqual({
      token: 'session-token-2',
      generation: 'rotated-elsewhere',
    });
  });

  it('persists the ten-minute expiry instead of Better Auth’s day', async () => {
    // The bug behind issue #122: without `overrideAll` the requested expiry is
    // spread, then overwritten, and the row lives a day instead of ten minutes.
    const token = await service.resolveSessionToken(OPTIONS);

    expect(rowFor(token).expiresAt).toEqual(START.add(Duration.minutes(10)).toDate());
  });

  it('marks the row delegated and names the credential it belongs to', async () => {
    // The additional-field defaults are applied *after* the override too, so a
    // service that asked for `delegated: true` without `overrideAll` would
    // still persist `false` and put the row on the user's device list.
    const token = await service.resolveSessionToken(OPTIONS);

    expect(rowFor(token)).toMatchObject({
      delegated: true,
      delegatedCredentialId: 'cred-1',
      userAgent: 'oppenheimer-api-token/abc',
    });
  });

  it('replaces the row a remint supersedes rather than stacking rows', async () => {
    // What made one account show 23 devices: a credential in steady use
    // re-mints every nine minutes, and every previous row stayed live.
    await service.resolveSessionToken(OPTIONS);
    clock.advance(CACHED_FOR); // the nine minutes until its cache entry expires
    await service.invalidate('cred-1', 'user-1');
    const second = await service.resolveSessionToken(OPTIONS);

    expect(rows.map((row) => row.token)).toEqual([second]);
    expect(deleteSessions).toHaveBeenCalledWith(['session-token-1']);
  });

  it('retires only the credential’s own rows', async () => {
    await service.resolveSessionToken(OPTIONS);
    await service.resolveSessionToken({ ...OPTIONS, credentialId: 'cred-2' });

    clock.advance(CACHED_FOR);
    await service.invalidate('cred-1', 'user-1');
    await service.resolveSessionToken(OPTIONS);

    expect(rows.map((row) => row.delegatedCredentialId)).toEqual(['cred-2', 'cred-1']);
  });

  it('leaves a device session alone when a credential re-mints', async () => {
    // A browser sign-in carries neither marker; sweeping by user would sign
    // someone out of their laptop every nine minutes.
    rows.push({
      token: 'browser-session',
      userId: testId('user-1'),
      userAgent: 'Mozilla/5.0',
      createdAt: START.toDate(),
      expiresAt: START.add(Duration.days(7)).toDate(),
      delegated: false,
      delegatedCredentialId: null,
    });

    await service.resolveSessionToken(OPTIONS);
    clock.advance(CACHED_FOR);
    await service.invalidate('cred-1', 'user-1');
    await service.resolveSessionToken(OPTIONS);

    expect(rows.map((row) => row.token)).toContain('browser-session');
  });

  it('leaves a sibling minted moments ago alone', async () => {
    // Two concurrent misses: why age, not order, marks a row superseded is
    // `RETIREMENT_GRACE_SECONDS`.
    const first = await service.resolveSessionToken(OPTIONS);
    await service.invalidate('cred-1', 'user-1');
    const second = await service.resolveSessionToken(OPTIONS);

    expect(rows.map((row) => row.token)).toEqual([first, second]);
    expect(deleteSessions).not.toHaveBeenCalled();
  });

  it('still hands back the token when the sweep fails', async () => {
    listSessions.mockRejectedValue(new Error('database down'));

    await expect(service.resolveSessionToken(OPTIONS)).resolves.toBe('session-token-1');
  });

  it('re-mints for every credential the user holds after a bulk revocation', async () => {
    await service.resolveSessionToken(OPTIONS);
    await service.resolveSessionToken({ ...OPTIONS, credentialId: 'cred-2' });
    expect(createSession).toHaveBeenCalledTimes(2);

    await service.invalidateForUser(testId('user-1'));

    expect(await service.resolveSessionToken(OPTIONS)).toBe('session-token-3');
    expect(await service.resolveSessionToken({ ...OPTIONS, credentialId: 'cred-2' })).toBe(
      'session-token-4',
    );
    expect(createSession).toHaveBeenCalledTimes(4);
  });

  it('leaves another user’s cached sessions alone', async () => {
    const other = { ...OPTIONS, credentialId: 'cred-9', userId: testId<UserId>('user-2') };
    await service.resolveSessionToken(other);

    await service.invalidateForUser(testId('user-1'));

    expect(await service.resolveSessionToken(other)).toBe('session-token-1');
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('still drops a single revoked credential', async () => {
    await service.resolveSessionToken(OPTIONS);

    await service.invalidate('cred-1', 'user-1');

    expect(await service.resolveSessionToken(OPTIONS)).toBe('session-token-2');
  });

  it('does not trust an entry written while the generation could not be read', async () => {
    cache.mget.mockRejectedValueOnce(new Error('redis down'));
    expect(await service.resolveSessionToken(OPTIONS)).toBe('session-token-1');
    // Written, but under a tag the next successful read (no stamp stored, so
    // the initial generation) does not match.
    expect(cache.set).toHaveBeenCalledWith(
      'delegated-session:cred-1',
      { token: 'session-token-1', generation: expect.not.stringMatching(/^initial$/) },
      expect.any(Number),
    );

    expect(await service.resolveSessionToken(OPTIONS)).toBe('session-token-2');
  });

  it('mints rather than failing when the cache is unavailable', async () => {
    cache.mget.mockRejectedValue(new Error('redis down'));
    cache.set.mockRejectedValue(new Error('redis down'));

    await expect(service.resolveSessionToken(OPTIONS)).resolves.toBe('session-token-1');
  });

  it('reports no token when a session cannot be minted', async () => {
    createSession.mockRejectedValue(new Error('database down'));

    await expect(service.resolveSessionToken(OPTIONS)).resolves.toBeNull();
  });

  it('reports a session it could not mint once, as an error, and answers null', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    createSession.mockRejectedValue(new Error('db down'));

    await expect(service.resolveSessionToken(OPTIONS)).resolves.toBeNull();

    expect(error.mock.calls).toStrictEqual([
      [{ message: 'Could not mint a delegated session', error: 'db down' }],
    ]);
    expect(warn).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('warns once per cache fault it works around, never with the token', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    cache.mget.mockRejectedValueOnce(new Error('redis down'));
    cache.set.mockRejectedValueOnce(new Error('redis down'));

    await expect(service.resolveSessionToken(OPTIONS)).resolves.toBe('session-token-1');

    expect(warn.mock.calls).toStrictEqual([
      [{ message: 'Delegated session cache read failed', error: 'redis down' }],
      [{ message: 'Delegated session cache write failed', error: 'redis down' }],
    ]);
    vi.restoreAllMocks();
  });
});
