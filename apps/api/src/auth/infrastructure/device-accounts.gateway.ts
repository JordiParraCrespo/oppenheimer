import { Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import { DEVICE_ACCOUNTS_MAX, type DeviceAccount, type UserId } from '@oppenheimer/shared';
import { auth } from './better-auth.config';
import { DeviceAccountMapper } from './device-account.mapper';
import type {
  DeviceAccountsAnswer,
  DeviceAccountsPort,
  DeviceCookieJar,
} from './device-accounts.port';
import {
  type CookiePair,
  expiredCookie,
  multiCookieName,
  type SessionCookieConfig,
  type SignedDeviceCookie,
  serializeCookie,
  signedDeviceCookies,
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
  constructor(private readonly clock: Clock) {}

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
    // The listing is authenticated by these cookies alone, and an expired
    // session authenticates nothing: an expired account is named only beside a
    // live one, which is what proves the caller is this device.
    if (!entries.some((entry) => entry.session && !entry.session.expired)) {
      return { accounts: [], setCookies };
    }
    let defaultUserId = main?.session && !main.session.expired ? main.session.user.id : null;
    if (!defaultUserId) {
      const next = multis
        .filter((entry) => entry.session && !entry.session.expired)
        .sort(byAddedOrder)[0];
      if (next) {
        setCookies.push(serializeCookie(cookie.name, next.pair.raw, cookie.attributes));
        defaultUserId = next.session?.user.id ?? null;
      }
    }
    return { accounts: await accountsOf(entries, defaultUserId), setCookies };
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
    const sessions = await betterAuthDeviceSessions(this.clock.now());
    const { main, multis } = signedDeviceCookies(cookieHeader, sessions.cookie);
    const entryOf = async (signed: SignedDeviceCookie, isMain: boolean): Promise<Entry> => ({
      ...signed,
      isMain,
      session: await sessions.find(signed.token),
    });
    return {
      cookie: sessions.cookie,
      main: main ? await entryOf(main, true) : null,
      multis: await Promise.all(multis.map((signed) => entryOf(signed, false))),
    };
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
  defaultUserId: UserId | null,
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
