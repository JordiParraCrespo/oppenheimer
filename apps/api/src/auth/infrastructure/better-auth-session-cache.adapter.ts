import { Injectable } from '@nestjs/common';
import { Clock, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type { SessionCachePort } from '../application/session-cache.port';
import { auth } from './better-auth.config';
import { sessionStore } from './better-auth-secondary-storage.adapter';

/** How many of one user's session rows a refresh or eviction reads. */
const MAX_SESSIONS_PER_USER = 1_000;

/** A `session` row as Better Auth's adapter returns it, which is also what it caches. */
interface SessionRow {
  id: string;
  token: string;
  expiresAt: Date | string;
  [field: string]: unknown;
}

/**
 * {@link SessionCachePort} over Better Auth's session store.
 *
 * Every method starts from the **database** rows, not from the cache's own
 * per-user index: that index is a cache entry too, so a session it never
 * recorded — one written before the cache existed, or whose index update was
 * lost — would otherwise be missed exactly when it matters.
 *
 * Failures propagate. A refresh that cannot write the new copy evicts the old
 * one instead (the session then answers from the database), and so does one that
 * raced another write of the same copy; one that can do
 * neither throws, because a stale copy of a deactivated account is a session
 * that should not work and still does.
 */
@Injectable()
export class BetterAuthSessionCacheAdapter implements SessionCachePort {
  constructor(private readonly clock: Clock) {}

  async refreshUser(userId: UserId): Promise<void> {
    const copies = await this.cachedCopies(userId);
    const context = await auth.$context;
    // Read after the copies: a write or a revocation that lands from here on
    // finds its copy changed or gone, and `replace` then leaves it dropped.
    const [user, sessions] = await Promise.all([
      context.internalAdapter.findUserById(userId),
      copies.size > 0 ? this.sessionRows(userId) : [],
    ]);
    if (!user) {
      await this.evictUser(userId);
      return;
    }

    const rows = new Map(sessions.map((session) => [session.token, session]));
    const now = this.clock.now();
    await Promise.all(
      [...copies].map(async ([token, copy]) => {
        const session = rows.get(token);
        // Revoked since the copies were read.
        if (!session) return sessionStore.delete(token);

        const ttlSeconds = Math.floor(
          Time.fromDate(new Date(session.expiresAt)).since(now).toSeconds(),
        );
        if (ttlSeconds <= 0) {
          await sessionStore.delete(token);
          return;
        }
        // The shape Better Auth writes on sign-in (`{ session, user }`), from
        // the same adapter reads, so its own `findSession` parses it unchanged.
        await sessionStore
          .replace(token, copy, JSON.stringify({ session, user }), ttlSeconds)
          .catch(() => sessionStore.delete(token));
      }),
    );
  }

  /**
   * The rows, and Better Auth's own index of the user's cached sessions too:
   * once the rows are gone (the account deletion cascades them), the index is
   * the only record of a session signed in a moment before.
   */
  async evictUser(userId: UserId): Promise<void> {
    const indexKey = `active-sessions-${userId}`;
    const [rows, index] = await Promise.all([this.sessionRows(userId), sessionStore.get(indexKey)]);
    const tokens = new Set(rows.map((session) => session.token));
    for (const entry of parseIndex(index)) tokens.add(entry.token);

    await Promise.all([...tokens].map((token) => sessionStore.delete(token)));
    await sessionStore.delete(indexKey);
  }

  async revokeOtherSessions(userId: UserId, keepSessionId: string): Promise<void> {
    const others = (await this.sessionRows(userId)).filter(
      (session) => session.id !== keepSessionId,
    );
    if (others.length === 0) return;
    const context = await auth.$context;
    // Deletes the rows; the `session.delete.before` hook in the config deletes
    // each one's cached copy first.
    await context.internalAdapter.deleteSessions(others.map((session) => session.token));
  }

  /** The user's sessions that have a cached copy, by token, each with its copy as stored. */
  private async cachedCopies(userId: UserId): Promise<Map<string, string>> {
    const copies = new Map<string, string>();
    await Promise.all(
      (await this.sessionRows(userId)).map(async ({ token }) => {
        const copy = await sessionStore.get(token);
        if (copy) copies.set(token, copy);
      }),
    );
    return copies;
  }

  private async sessionRows(userId: UserId): Promise<SessionRow[]> {
    const context = await auth.$context;
    return context.adapter.findMany<SessionRow>({
      model: 'session',
      where: [{ field: 'userId', value: userId }],
      // Better Auth caps `findMany` at 100 rows unless told otherwise. A person
      // holds a handful of devices and one bridge per active credential; the
      // cap only has to be well clear of that.
      limit: MAX_SESSIONS_PER_USER,
    });
  }
}

/** Better Auth's per-user index: `[{ token, expiresAt }]`, JSON. */
function parseIndex(raw: string | null): { token: string }[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is { token: string } =>
            typeof entry === 'object' && entry !== null && typeof entry.token === 'string',
        )
      : [];
  } catch {
    return [];
  }
}
