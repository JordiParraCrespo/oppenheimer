import { Injectable } from '@nestjs/common';
import { DEVICE_ACCOUNTS_MAX, type DeviceAccount } from '@oppenheimer/shared';
import { DeviceAccountMapper } from '../device-account.mapper';
import { auth } from './better-auth.config';
import type {
  DeviceAccountsAnswer,
  DeviceAccountsPort,
  DeviceCookieJar,
} from './device-accounts.port';
import {
  type CookiePair,
  cookiePairs,
  expiredCookie,
  isMultiCookie,
  multiCookieName,
  type SessionCookieConfig,
  serializeCookie,
  unsignCookieValue,
} from './device-cookies.util';
import { betterAuthDeviceSessions, type DeviceSession } from './device-sessions.adapter';

interface Entry {
  pair: CookiePair;
  token: string;
  isMain: boolean;
  /** `null` when no session has this token any more (revoked, deleted). */
  session: DeviceSession | null;
}

interface Device {
  cookie: SessionCookieConfig;
  main: Entry | null;
  multis: Entry[];
}

/**
 * {@link DeviceAccountsPort} over Better Auth's `multiSession` cookies. Reads
 * each signed cookie's session alone (`betterAuthDeviceSessions`), writes the
 * cookies itself, and revokes through Better Auth's internal adapter, so the
 * session cache's delete hooks run as for any revocation.
 */
@Injectable()
export class DeviceAccountsGateway implements DeviceAccountsPort {
  async list(jar: DeviceCookieJar): Promise<DeviceAccountsAnswer> {
    const device = await this.read(jar.cookieHeader);
    const { cookie, main, multis } = device;
    const setCookies = multis
      .filter((entry) => !entry.session)
      .map((entry) => expiredCookie(entry.pair.name, cookie.attributes));

    if (main?.session && !main.session.expired) {
      const own = multiCookieName(cookie.name, main.token).toLowerCase();
      const adopted = multis.some((entry) => entry.pair.name.toLowerCase() === own);
      const held = multis.filter((entry) => entry.session).length;
      if (!adopted && held < DEVICE_ACCOUNTS_MAX) {
        setCookies.push(
          serializeCookie(
            multiCookieName(cookie.name, main.token),
            main.pair.raw,
            cookie.attributes,
          ),
        );
      }
    }

    const entries = [...(main ? [main] : []), ...multis];
    return { accounts: await accountsOf(entries, main?.session?.user.id ?? null), setCookies };
  }

  async signOut(jar: DeviceCookieJar): Promise<DeviceAccountsAnswer> {
    const { cookie, main, multis } = await this.read(jar.cookieHeader);
    const entries = [...(main ? [main] : []), ...multis];
    const target = jar.actingToken ?? main?.token ?? null;
    const userId = entries.find((entry) => entry.token === target)?.session?.user.id ?? null;
    const leaving = entries.filter(
      (entry) => entry.token === target || (userId !== null && entry.session?.user.id === userId),
    );
    const staying = entries.filter((entry) => !leaving.includes(entry) && entry.session);

    const context = await auth.$context;
    const tokens = [...new Set([...(target ? [target] : []), ...leaving.map((e) => e.token)])];
    await context.internalAdapter.deleteSessions(tokens);

    const setCookies = leaving
      .filter((entry) => !entry.isMain)
      .map((entry) => expiredCookie(entry.pair.name, cookie.attributes));

    let defaultUserId = main?.session?.user.id ?? null;
    if (main && leaving.includes(main)) {
      const next = staying
        .filter((entry) => !entry.isMain && !entry.session?.expired)
        .sort(byAddedOrder)[0];
      setCookies.push(
        next
          ? serializeCookie(cookie.name, next.pair.raw, cookie.attributes)
          : expiredCookie(cookie.name, cookie.attributes),
      );
      defaultUserId = next?.session?.user.id ?? null;
    }

    return { accounts: await accountsOf(staying, defaultUserId), setCookies };
  }

  async signOutAll(jar: DeviceCookieJar): Promise<{ setCookies: string[] }> {
    const headers = new Headers(jar.cookieHeader ? { cookie: jar.cookieHeader } : {});
    const { headers: answered } = await auth.api.signOut({ headers, returnHeaders: true });
    return { setCookies: answered.getSetCookie() };
  }

  private async read(cookieHeader: string | undefined): Promise<Device> {
    const sessions = await betterAuthDeviceSessions();
    const { cookie } = sessions;
    const pairs = cookiePairs(cookieHeader);
    const seen = new Set<string>();
    const entryOf = async (pair: CookiePair, isMain: boolean): Promise<Entry | null> => {
      const token = unsignCookieValue(pair.raw, cookie.secret);
      if (!token || seen.has(`${isMain}:${token}`)) return null;
      seen.add(`${isMain}:${token}`);
      return { pair, token, isMain, session: await sessions.find(token) };
    };
    const mainPair = pairs.find((pair) => pair.name === cookie.name);
    const main = mainPair ? await entryOf(mainPair, true) : null;
    const multis: Entry[] = [];
    for (const pair of pairs.filter((p) => isMultiCookie(cookie.name, p.name))) {
      if (multis.length >= DEVICE_ACCOUNTS_MAX) break;
      const entry = await entryOf(pair, false);
      if (entry) multis.push(entry);
    }
    return { cookie, main, multis };
  }
}

function byAddedOrder(a: Entry, b: Entry): number {
  return (a.session?.createdAt.getTime() ?? 0) - (b.session?.createdAt.getTime() ?? 0);
}

/**
 * One row per account, a live session preferred over an expired one of the
 * same account, in the order the accounts were added on the device.
 */
async function accountsOf(
  entries: Entry[],
  defaultUserId: string | null,
): Promise<DeviceAccount[]> {
  const byUser = new Map<string, Entry>();
  for (const entry of entries) {
    const session = entry.session;
    if (!session) continue;
    const held = byUser.get(session.user.id);
    if (!held || (held.session?.expired && !session.expired)) byUser.set(session.user.id, entry);
  }
  const chosen = [...byUser.values()].sort(byAddedOrder);
  const workspaces = await workspacesOf(chosen);
  return chosen.flatMap(({ session }) =>
    session
      ? [
          DeviceAccountMapper.toResponse({
            user: session.user,
            workspace: workspaces.get(session.activeOrganizationId ?? '') ?? null,
            isDefault: session.user.id === defaultUserId,
            expired: session.expired,
          }),
        ]
      : [],
  );
}

async function workspacesOf(
  entries: Entry[],
): Promise<Map<string, { name: string; slug: string } | null>> {
  const ids = [...new Set(entries.flatMap((entry) => entry.session?.activeOrganizationId ?? []))];
  const context = await auth.$context;
  const rows = await Promise.all(
    ids.map(async (id) => {
      const row = await context.adapter.findOne({
        model: 'organization',
        where: [{ field: 'id', value: id }],
      });
      return [id, DeviceAccountMapper.toWorkspace(row)] as const;
    }),
  );
  return new Map(rows);
}
