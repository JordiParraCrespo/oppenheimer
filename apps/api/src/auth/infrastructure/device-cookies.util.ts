import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DEVICE_ACCOUNTS_MAX } from '@oppenheimer/shared';

/** Length of a base64 HMAC-SHA256, as Better Auth signs its cookies. */
const COOKIE_SIGNATURE_LENGTH = 44;

/**
 * The marker `multiSession` puts between the session cookie's name and the
 * token in each account's cookie (`<name>_multi-<token, lower-cased>`).
 */
const MULTI_MARKER = '_multi-';

/** A cookie as the request carried it: its name and its still-encoded value. */
export interface CookiePair {
  name: string;
  raw: string;
}

/** The session cookie's name and attributes, and the secret its value is signed with. */
export interface SessionCookieConfig {
  name: string;
  secret: string;
  attributes: CookieAttributes;
}

export interface CookieAttributes {
  maxAge?: number;
  path?: string;
  domain?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
  partitioned?: boolean;
}

/** The pairs of a `Cookie` header, in order, values left encoded so they can be moved unchanged. */
export function cookiePairs(header: string | undefined): CookiePair[] {
  if (!header) return [];
  const pairs: CookiePair[] = [];
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    if (name) pairs.push({ name, raw: part.slice(eq + 1).trim() });
  }
  return pairs;
}

export function cookieHeaderOf(pairs: readonly CookiePair[]): string {
  return pairs.map(({ name, raw }) => `${name}=${raw}`).join('; ');
}

export function multiCookieName(sessionCookieName: string, token: string): string {
  return `${sessionCookieName}${MULTI_MARKER}${token.toLowerCase()}`;
}

/**
 * Whether a cookie is one of `multiSession`'s for this session cookie. Compared
 * without case: the plugin lower-cases names it reads back in places.
 */
export function isMultiCookie(sessionCookieName: string, name: string): boolean {
  return name.toLowerCase().startsWith(`${sessionCookieName}${MULTI_MARKER}`.toLowerCase());
}

/**
 * The token a signed cookie value carries, or `null` when its signature does
 * not verify. The same HMAC Better Auth signs with (better-call's
 * `signCookieValue`, over the token, not the cookie's name), compared in
 * constant time.
 */
export function unsignCookieValue(raw: string, secret: string): string | null {
  const value = safeDecode(raw);
  const dot = value.lastIndexOf('.');
  if (dot < 1) return null;
  const token = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (signature.length !== COOKIE_SIGNATURE_LENGTH) return null;
  const given = Buffer.from(signature);
  const wanted = Buffer.from(signatureOf(token, secret));
  return given.length === wanted.length && timingSafeEqual(given, wanted) ? token : null;
}

/** A token signed as Better Auth signs a cookie value, encoded for the header. */
export function signCookieValue(token: string, secret: string): string {
  return encodeURIComponent(`${token}.${signatureOf(token, secret)}`);
}

/** One `Set-Cookie` value. `maxAge: 0` expires it. */
export function serializeCookie(name: string, raw: string, attributes: CookieAttributes): string {
  let cookie = `${name}=${raw}`;
  if (attributes.maxAge !== undefined) cookie += `; Max-Age=${Math.floor(attributes.maxAge)}`;
  if (attributes.domain) cookie += `; Domain=${attributes.domain}`;
  cookie += `; Path=${attributes.path ?? '/'}`;
  if (attributes.httpOnly) cookie += '; HttpOnly';
  if (attributes.secure || attributes.partitioned) cookie += '; Secure';
  if (attributes.sameSite) {
    const sameSite = attributes.sameSite;
    cookie += `; SameSite=${sameSite.charAt(0).toUpperCase()}${sameSite.slice(1).toLowerCase()}`;
  }
  if (attributes.partitioned) cookie += '; Partitioned';
  return cookie;
}

export function expiredCookie(name: string, attributes: CookieAttributes): string {
  return serializeCookie(name, '', { ...attributes, maxAge: 0 });
}

/** The name and still-encoded value of one `Set-Cookie` value. */
export function setCookieNameValue(setCookie: string): CookiePair | null {
  const end = setCookie.indexOf(';');
  const pair = end === -1 ? setCookie : setCookie.slice(0, end);
  const eq = pair.indexOf('=');
  if (eq < 1) return null;
  return { name: pair.slice(0, eq).trim(), raw: pair.slice(eq + 1).trim() };
}

/** A signed session cookie on the device whose signature verified. */
export interface SignedDeviceCookie {
  pair: CookiePair;
  token: string;
}

export interface SignedDeviceCookies {
  main: SignedDeviceCookie | null;
  /** In the order the browser sent them, one per token, at most `DEVICE_ACCOUNTS_MAX`. */
  multis: SignedDeviceCookie[];
}

/**
 * The device's signed session cookies: the main cookie, and `multiSession`'s
 * cookies, each unsigned once and kept only when its signature verifies. A
 * multi cookie repeating a token already kept is dropped, and no more than a
 * device may hold are kept, so a stuffed jar costs no more session reads than
 * a full one. The main cookie and a multi cookie may carry the same token (the
 * default account's own cookie).
 */
export function signedDeviceCookies(
  header: string | undefined,
  cookie: Pick<SessionCookieConfig, 'name' | 'secret'>,
): SignedDeviceCookies {
  const pairs = cookiePairs(header);
  const signed = (pair: CookiePair): SignedDeviceCookie | null => {
    const token = unsignCookieValue(pair.raw, cookie.secret);
    return token ? { pair, token } : null;
  };
  const mainPair = pairs.find((pair) => pair.name === cookie.name);
  const multis: SignedDeviceCookie[] = [];
  for (const pair of pairs) {
    if (multis.length >= DEVICE_ACCOUNTS_MAX) break;
    if (!isMultiCookie(cookie.name, pair.name)) continue;
    const entry = signed(pair);
    if (entry && !multis.some((kept) => kept.token === entry.token)) multis.push(entry);
  }
  return { main: mainPair ? signed(mainPair) : null, multis };
}

const ORIGINAL_COOKIE = Symbol('oppenheimer.deviceCookieHeader');
const RAW_SET_HEADER = Symbol('oppenheimer.rawSetHeader');

/**
 * Keep the `Cookie` header as the browser sent it, before account selection
 * presents the acting session as the main cookie. Only the device's accounts
 * (which account is the default, which have a cookie of their own) read it.
 */
export function keepDeviceCookieHeader(request: IncomingMessage): void {
  if (ORIGINAL_COOKIE in request) return;
  Object.defineProperty(request, ORIGINAL_COOKIE, { value: request.headers.cookie });
}

export function deviceCookieHeaderOf(request: IncomingMessage): string | undefined {
  return ORIGINAL_COOKIE in request
    ? (request as unknown as Record<symbol, string | undefined>)[ORIGINAL_COOKIE]
    : request.headers.cookie;
}

/**
 * Keep the response's own `setHeader` before account selection wraps it, so
 * the device's accounts can write the main cookie on purpose (promoting the
 * next account when the default signs out).
 */
export function keepRawSetHeader(response: ServerResponse): void {
  if (RAW_SET_HEADER in response) return;
  Object.defineProperty(response, RAW_SET_HEADER, { value: response.setHeader.bind(response) });
}

/** Append `Set-Cookie` values as written, past account selection's rewrite. */
export function appendDeviceCookies(response: ServerResponse, cookies: readonly string[]): void {
  if (cookies.length === 0) return;
  const raw =
    RAW_SET_HEADER in response
      ? (response as unknown as Record<symbol, ServerResponse['setHeader']>)[RAW_SET_HEADER]
      : response.setHeader.bind(response);
  const existing = response.getHeader('set-cookie');
  const kept =
    existing === undefined ? [] : Array.isArray(existing) ? existing : [String(existing)];
  raw('set-cookie', [...kept, ...cookies]);
}

function signatureOf(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token, 'utf8').digest('base64');
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
