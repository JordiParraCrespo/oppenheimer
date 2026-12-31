import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { Duration } from '@oppenheimer/backend-core';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { recordOf } from '@oppenheimer/shared/json';
import {
  PREVIEW_COOKIE_NAMES,
  previewCookieName,
} from '../../sessions/modules/previews/domain/session-preview.policy';

/**
 * The pieces of a preview origin's HTTP that are pure: its cookie, and what
 * it rewrites so the session's app sees `localhost:<port>` as it would on
 * the host.
 */

/** How long a reader stays in a preview without opening it again from the console. */
export const PREVIEW_COOKIE_TTL_MS = Duration.hours(12).toMilliseconds();

/** What a preview's cookie says: whose reading of which session's port, until when. */
export interface PreviewCookieClaim {
  sessionId: SessionId;
  port: number;
  userId: UserId;
  organizationId: OrganizationId;
  expiresAt: number;
}

/** The cookie's signing key, derived from the auth secret for this one use. */
export function previewCookieKey(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'oppenheimer', 'preview-cookie', 32));
}

/** What a cookie carries. Its signature is checked before it is read, so only this file wrote it. */
interface PreviewCookieBody {
  s: SessionId;
  p: number;
  u: UserId;
  o: OrganizationId;
  e: number;
}

function isPreviewCookieBody(value: unknown): value is PreviewCookieBody {
  const { s, p, u, o, e } = recordOf(value);
  return (
    [s, u, o].every((id) => typeof id === 'string') &&
    [p, e].every((figure) => typeof figure === 'number')
  );
}

export function signPreviewCookie(key: Buffer, claim: PreviewCookieClaim): string {
  const body = Buffer.from(
    JSON.stringify({
      s: claim.sessionId,
      p: claim.port,
      u: claim.userId,
      o: claim.organizationId,
      e: claim.expiresAt,
    } satisfies PreviewCookieBody),
  ).toString('base64url');
  return `${body}.${mac(key, body)}`;
}

/** The claim a cookie carries, or null when it is forged, malformed or expired. */
export function verifyPreviewCookie(
  key: Buffer,
  value: string | undefined,
  now: number,
): PreviewCookieClaim | null {
  if (!value) return null;
  const [body, signature] = value.split('.');
  if (!body || !signature) return null;
  const expected = Buffer.from(mac(key, body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const raw: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!isPreviewCookieBody(raw)) return null;
    const claim = {
      sessionId: raw.s,
      port: raw.p,
      userId: raw.u,
      organizationId: raw.o,
      expiresAt: raw.e,
    };
    return claim.expiresAt > now ? claim : null;
  } catch {
    return null;
  }
}

function mac(key: Buffer, body: string): string {
  return createHmac('sha256', key).update(body).digest('base64url');
}

/**
 * Every value a `Cookie` header carries under one name, in the order sent.
 * More than one can arrive (a partitioned and an unpartitioned copy, or one a
 * page planted), so a reader tries each rather than trusting the first.
 */
export function cookieValues(header: string | undefined, name: string): string[] {
  const values: string[] = [];
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) values.push(rest.join('='));
  }
  return values;
}

/**
 * The `Set-Cookie` that keeps a reader in a preview. Framed by the console it
 * is `SameSite=None; Partitioned`, so it is sent only under the console's
 * site: another site that frames or posts to the preview carries none. Opened
 * in a tab of its own it is `Lax`. `Secure` wherever the browser takes it
 * (https, or a `localhost` name), which is also when it carries the
 * `__Host-` prefix: never a `Domain`, always `Path=/`.
 */
export function previewSetCookie(
  value: string,
  options: { embed: boolean; secure: boolean },
): string {
  const parts = [
    `${previewCookieName(options.secure)}=${value}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(Duration.milliseconds(PREVIEW_COOKIE_TTL_MS).toSeconds())}`,
  ];
  if (options.embed && options.secure) parts.push('SameSite=None', 'Secure', 'Partitioned');
  else {
    parts.push('SameSite=Lax');
    if (options.secure) parts.push('Secure');
  }
  return parts.join('; ');
}

/** Headers that describe one hop, never forwarded. */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * What tells the app where the request really came from. Dropped: the app
 * answers as on the host, and a framework that compares a forwarded host with
 * the `Origin` (Next's server actions) would refuse the preview.
 */
const FORWARDING = new Set([
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
]);

/**
 * The request's headers as the app is sent them: `Host` is `localhost:<port>`,
 * `Origin` and `Referer` that name the preview name `localhost:<port>`
 * instead, the preview's own cookie is taken out, and with `upgrade` the
 * hop-by-hop headers a WebSocket handshake needs are kept.
 */
export function upstreamHeaders(
  headers: IncomingHttpHeaders,
  options: { previewOrigin: string; port: number; upgrade: boolean },
): Record<string, string | string[]> {
  const local = `http://localhost:${options.port}`;
  const out: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    if (FORWARDING.has(name)) continue;
    if (
      HOP_BY_HOP.has(name) &&
      !(options.upgrade && (name === 'connection' || name === 'upgrade'))
    ) {
      continue;
    }
    out[name] = value;
  }
  out.host = `localhost:${options.port}`;
  if (out.origin === options.previewOrigin) out.origin = local;
  const referer = out.referer;
  if (
    typeof referer === 'string' &&
    (referer === options.previewOrigin || referer.startsWith(`${options.previewOrigin}/`))
  ) {
    out.referer = local + referer.slice(options.previewOrigin.length);
  }
  const cookie =
    typeof out.cookie === 'string' ? withoutCookies(out.cookie, PREVIEW_COOKIE_NAMES) : undefined;
  if (cookie) out.cookie = cookie;
  else delete out.cookie;
  return out;
}

/** A cookie that a cross-site frame keeps: `SameSite=None; Secure; Partitioned`. */
function partitioned(cookie: string): string {
  const [pair, ...attributes] = cookie.split(';').map((part) => part.trim());
  const kept = attributes.filter(
    (attribute) => !/^(samesite|secure|partitioned)(=|$)/i.test(attribute),
  );
  return [pair, ...kept, 'SameSite=None', 'Secure', 'Partitioned'].join('; ');
}

function withoutCookies(header: string, names: readonly string[]): string {
  return header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && !names.includes(part.split('=')[0] as string))
    .join('; ');
}

/**
 * The app's response headers as the reader is sent them: a redirect to
 * `localhost:<port>` (or `127.0.0.1`) lands on the preview, a cookie loses
 * the `Domain` that would name localhost, `X-Frame-Options` gives way to
 * `frame-ancestors` naming the console alone, and hop-by-hop headers stay on
 * their hop.
 *
 * With `partitionCookies` (wherever the browser keeps a `Secure` cookie) every
 * app cookie becomes `SameSite=None; Secure; Partitioned`: the preview is
 * framed by a console on another site, where a `Lax`, `Strict` or default
 * cookie is refused and the app's own sign-in would never stick. Partitioned,
 * it is kept and sent only under the site that framed it (or the preview's
 * own tab), so another site still cannot ride it.
 */
export function downstreamHeaders(
  headers: IncomingHttpHeaders,
  options: {
    previewOrigin: string;
    port: number;
    consoleOrigin: string;
    partitionCookies: boolean;
  },
): OutgoingHttpHeaders {
  const out: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || HOP_BY_HOP.has(name) || name === 'x-frame-options') continue;
    out[name] = value;
  }
  const location = out.location;
  if (typeof location === 'string') {
    out.location = location.replace(
      new RegExp(`^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\]):${options.port}(?=/|$|\\?|#)`),
      options.previewOrigin,
    );
  }
  const cookies = out['set-cookie'];
  if (Array.isArray(cookies)) {
    out['set-cookie'] = cookies.map((cookie) => {
      // Every `Domain`: a second one would still name a parent of the preview.
      const local = cookie.replace(/;\s*domain=[^;]*/gi, '');
      return options.partitionCookies ? partitioned(local) : local;
    });
  }
  // A second policy is enforced beside the app's own: it can only narrow it.
  const own = out['content-security-policy'];
  const frame = `frame-ancestors ${options.consoleOrigin}`;
  const policies: string[] = own === undefined ? [] : Array.isArray(own) ? own : [String(own)];
  // Comma-joined policies are enforced as separate ones, like separate headers.
  out['content-security-policy'] = [...policies, frame].join(', ');
  return out;
}
