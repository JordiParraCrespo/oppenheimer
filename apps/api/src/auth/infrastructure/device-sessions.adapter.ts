import type { IncomingHttpHeaders } from 'node:http';
import { Time } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { isOrganizationId } from '../domain/stored-id.policy';
import { auth } from './better-auth.config';
import { userIdOf } from './better-auth.util';
import type { CookieAttributes, SessionCookieConfig } from './device-cookies.util';

/** What selection needs from Better Auth, read once per request. */
export interface DeviceSessions {
  cookie: SessionCookieConfig;
  /** The user a live session token belongs to; `null` for an unknown or expired one. */
  ownerOf(token: string): Promise<UserId | null>;
  /** The user a bearer session token belongs to, on Better Auth's own routes. */
  bearerOwnerOf(headers: IncomingHttpHeaders): Promise<string | null>;
}

export interface DeviceSession {
  token: string;
  createdAt: Date;
  /** Past its expiry but still on record: the account is listed, and cannot be acted as. */
  expired: boolean;
  activeOrganizationId: OrganizationId | null;
  user: { id: UserId; name: string; email: string; image: string | null };
}

/**
 * The device's sessions as Better Auth keeps them, live or expired as of `now`. A token is read with
 * `findSession`, which falls back to Postgres on a Redis miss; never with
 * `findSessions`, which under a `secondaryStorage` answers from Redis alone and
 * would drop a live account on a cache miss.
 */
export async function betterAuthDeviceSessions(
  now: Time,
): Promise<DeviceSessions & { find(token: string): Promise<DeviceSession | null> }> {
  const context = await auth.$context;
  const find = async (token: string): Promise<DeviceSession | null> => {
    const found = await context.internalAdapter.findSession(token);
    if (!found) return null;
    const { activeOrganizationId } = found.session as { activeOrganizationId?: unknown };
    return {
      token: found.session.token,
      createdAt: new Date(found.session.createdAt),
      expired: !Time.fromDate(new Date(found.session.expiresAt)).isAfter(now),
      activeOrganizationId: isOrganizationId(activeOrganizationId) ? activeOrganizationId : null,
      user: {
        id: userIdOf(found.user.id),
        name: found.user.name,
        email: found.user.email,
        image: found.user.image ?? null,
      },
    };
  };
  return {
    cookie: {
      name: context.authCookies.sessionToken.name,
      secret: context.secret,
      attributes: context.authCookies.sessionToken.attributes as CookieAttributes,
    },
    find,
    ownerOf: async (token) => {
      const session = await find(token);
      return session && !session.expired ? session.user.id : null;
    },
    bearerOwnerOf: async (headers: IncomingHttpHeaders) => {
      const authorization = headers.authorization;
      if (!authorization) return null;
      const found = await auth.api
        .getSession({ headers: new Headers({ authorization }) })
        .catch(() => null);
      return found?.user.id ?? null;
    },
  };
}
