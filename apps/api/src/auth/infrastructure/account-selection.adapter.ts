import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import type { AllExceptionsFilter } from '@oppenheimer/backend-core';
import { AppError } from '@oppenheimer/backend-core';
import {
  ACCOUNT_QUERY_PARAM,
  accountIdSchema,
  DEVICE_ACCOUNTS_MAX,
  PROBLEM_JSON_CONTENT_TYPE,
} from '@oppenheimer/shared';
import type { AccountSelectingRequest, ActingAccount } from '../domain/acting-account.types';
import { AuthErrors } from '../domain/auth.errors';
import {
  type CookiePair,
  cookieHeaderOf,
  cookiePairs,
  isMultiCookie,
  keepDeviceCookieHeader,
  keepRawSetHeader,
  multiCookieName,
  type SessionCookieConfig,
  setCookieNameValue,
  unsignCookieValue,
} from './device-cookies.util';
import { betterAuthDeviceSessions, type DeviceSessions } from './device-sessions.adapter';

const ACCOUNT_HEADER = 'x-oppenheimer-account';

/**
 * The `GET` routes a browser opens as an `EventSource`, which cannot send a
 * header, so the account rides in the query instead. Nowhere else is the
 * query read: a link someone pastes cannot pick the account it acts as.
 */
export const ACCOUNT_STREAM_ROUTES: readonly RegExp[] = [
  /^\/api\/v1\/events\/?$/,
  /^\/api\/v1\/bots\/[^/]+\/stream\/?$/,
];

/**
 * Better Auth routes that make a session rather than act with one: a sign-in,
 * a sign-up, an OAuth callback, and sign-out, which `multiSession` extends to
 * every account on the device. The header is ignored there. A sign-in becomes
 * the device's default account (Better Auth sets the main cookie and keeps the
 * previous one as a multi cookie), which is what adding an account is.
 */
const SESSION_MAKING_ROUTES: readonly RegExp[] = [
  /^\/api\/auth\/sign-in\//,
  /^\/api\/auth\/sign-up\//,
  /^\/api\/auth\/callback\//,
  /^\/api\/auth\/oauth2\/callback\//,
  /^\/api\/auth\/sign-out\/?$/,
];

const BETTER_AUTH_PREFIX = '/api/auth/';

export interface AccountSelectionOptions {
  sessions(): Promise<DeviceSessions>;
  /** Write the refusal as the API writes every error (a problem document). */
  refuse(request: IncomingMessage, response: ServerResponse, error: AppError): void;
}

type Next = (error?: unknown) => void;

/**
 * The selection as the API mounts it (`main.ts`, and the integration suite
 * that drives it): Better Auth's sessions, refusals written as the problem
 * documents every other error is.
 */
export function betterAuthAccountSelection(
  problems: Pick<AllExceptionsFilter, 'toProblemDetails'>,
) {
  return accountSelection({
    sessions: betterAuthDeviceSessions,
    refuse: (request, response, error) => {
      const problem = problems.toProblemDetails(error, { instance: request.url });
      response.statusCode = problem.status;
      response.setHeader('content-type', PROBLEM_JSON_CONTENT_TYPE);
      response.end(JSON.stringify(problem));
    },
  });
}

/**
 * Picks which of the device's accounts a request acts as, before Better Auth's
 * handler and before any guard: an Express middleware `main.ts` mounts ahead
 * of both.
 *
 * Its output is `request.actingAccount`, frozen. To Better Auth, which reads
 * the session from the main cookie and nothing else, it presents that account
 * by rewriting the request's `Cookie` header so the main cookie carries the
 * acting account's signed value, and it moves any main-cookie `Set-Cookie`
 * the response writes onto that account's own cookie, so acting as an account
 * never makes it the device's default. Nothing else knows the rewrite exists.
 *
 * Fails closed: a named account with no live signed session on the device is
 * `AUTH_003`, never served as the default account; a malformed id `AUTH_004`;
 * a bearer credential for someone else `AUTH_005`.
 */
export function accountSelection(options: AccountSelectionOptions) {
  return (request: IncomingMessage, response: ServerResponse, next: Next): void => {
    select(options, request, response).then(
      (refusal) => (refusal ? options.refuse(request, response, refusal) : next()),
      next,
    );
  };
}

async function select(
  options: AccountSelectionOptions,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<AppError | null> {
  const path = pathOf(request);
  const named = namedAccount(request, path);
  if (named === undefined) return null;
  if (named === null || !accountIdSchema.safeParse(named).success) {
    return new AppError(AuthErrors.ACCOUNT_INVALID, {
      detail: 'Name one account, by its user id, in the header or the stream’s query.',
    });
  }
  if (SESSION_MAKING_ROUTES.some((route) => route.test(path))) return null;

  const sessions = await options.sessions();

  if (hasBearer(request)) {
    if (!path.startsWith(BETTER_AUTH_PREFIX)) {
      stamp(request, 'requestedAccount', named);
      return null;
    }
    const owner = await sessions.bearerOwnerOf(request.headers);
    return owner === named ? null : new AppError(AuthErrors.ACCOUNT_MISMATCH);
  }

  const found = await findSession(sessions, cookiePairs(request.headers.cookie), named);
  if (!found) return new AppError(AuthErrors.ACCOUNT_NOT_SIGNED_IN);

  const acting: ActingAccount = Object.freeze({ userId: named, sessionToken: found.token });
  stamp(request, 'actingAccount', acting);
  if (!found.isMain) {
    presentAsMain(request, sessions.cookie, found.pair);
    keepDefaultCookie(response, sessions.cookie, acting);
  }
  return null;
}

/**
 * The account a request names: `undefined` when it names none, `null` when it
 * names it more than once or in two places that disagree.
 */
function namedAccount(request: IncomingMessage, path: string): string | null | undefined {
  const header = request.headers[ACCOUNT_HEADER];
  if (Array.isArray(header)) return null;
  const query =
    request.method === 'GET' && ACCOUNT_STREAM_ROUTES.some((route) => route.test(path))
      ? queryAccount(request)
      : undefined;
  if (query === null) return null;
  if (header !== undefined && query !== undefined && header !== query) return null;
  return header ?? query;
}

function queryAccount(request: IncomingMessage): string | null | undefined {
  const values = new URL(request.url ?? '/', 'http://localhost').searchParams.getAll(
    ACCOUNT_QUERY_PARAM,
  );
  if (values.length === 0) return undefined;
  return values.length === 1 ? values[0] : null;
}

interface FoundSession {
  token: string;
  pair: CookiePair;
  isMain: boolean;
}

/**
 * The signed session of `userId` among the cookies, the main cookie first.
 * At most the main cookie and as many multi cookies as a device may hold are
 * read, each a Redis read (Postgres on a miss), so a stuffed cookie jar costs
 * no more than a full device.
 */
async function findSession(
  sessions: DeviceSessions,
  pairs: CookiePair[],
  userId: string,
): Promise<FoundSession | null> {
  const { name, secret } = sessions.cookie;
  const main = pairs.find((pair) => pair.name === name);
  const multis = pairs
    .filter((pair) => isMultiCookie(name, pair.name))
    .slice(0, DEVICE_ACCOUNTS_MAX);
  const candidates = [
    ...(main ? [{ pair: main, isMain: true }] : []),
    ...multis.map((pair) => ({ pair, isMain: false })),
  ];
  const read = new Set<string>();
  for (const candidate of candidates) {
    const token = unsignCookieValue(candidate.pair.raw, secret);
    if (!token || read.has(token)) continue;
    read.add(token);
    if ((await sessions.ownerOf(token)) === userId) return { token, ...candidate };
  }
  return null;
}

function presentAsMain(request: IncomingMessage, cookie: SessionCookieConfig, acting: CookiePair) {
  keepDeviceCookieHeader(request);
  const others = cookiePairs(request.headers.cookie).filter((pair) => pair.name !== cookie.name);
  request.headers.cookie = cookieHeaderOf([...others, { name: cookie.name, raw: acting.raw }]);
}

/**
 * Every write of the response's headers moves a main-cookie `Set-Cookie` onto
 * the acting account's own cookie as it is written: a rolling refresh, a
 * re-issued session, an expiry, impersonation's forwarded cookie, and any
 * route added later. A value that carries a new token goes under that token's
 * cookie (the account's next session); any other value (an expiry, which
 * Better Auth writes empty) goes under the acting account's own name.
 */
function keepDefaultCookie(
  response: ServerResponse,
  cookie: SessionCookieConfig,
  acting: ActingAccount,
): void {
  keepRawSetHeader(response);
  const rewrite = (value: string): string => {
    const pair = setCookieNameValue(value);
    if (!pair || pair.name !== cookie.name) return value;
    const token = pair.raw ? unsignCookieValue(pair.raw, cookie.secret) : null;
    return `${multiCookieName(cookie.name, token ?? acting.sessionToken)}${value.slice(pair.name.length)}`;
  };
  const rewriteValue = <T>(name: string, value: T): T => {
    if (name.toLowerCase() !== 'set-cookie') return value;
    if (Array.isArray(value)) return value.map((item) => rewrite(String(item))) as T;
    return (typeof value === 'string' ? rewrite(value) : value) as T;
  };

  const setHeader = response.setHeader.bind(response);
  response.setHeader = (name, value) => setHeader(name, rewriteValue(name, value));

  if (typeof response.appendHeader === 'function') {
    const appendHeader = response.appendHeader.bind(response);
    response.appendHeader = (name, value) => appendHeader(name, rewriteValue(name, value));
  }

  const writeHead = response.writeHead.bind(response) as (...args: unknown[]) => ServerResponse;
  response.writeHead = ((...args: unknown[]) => {
    const at = typeof args[1] === 'string' ? 2 : 1;
    const headers = args[at];
    if (Array.isArray(headers)) {
      args[at] = headers.map((item, index) =>
        index % 2 === 1 ? rewriteValue(String(headers[index - 1]), item) : item,
      );
    } else if (headers && typeof headers === 'object') {
      args[at] = Object.fromEntries(
        Object.entries(headers as OutgoingHttpHeaders).map(([name, value]) => [
          name,
          rewriteValue(name, value),
        ]),
      );
    }
    return writeHead(...args);
  }) as ServerResponse['writeHead'];
}

/**
 * Whether the request presents a credential the way `CredentialScopeResolver`
 * reads one (a non-blank `x-api-key`, or an `Authorization: Bearer` with a
 * value). Anything else is the cookie's request, selected here, so a header
 * beside an `Authorization` the resolver ignores cannot fall back to the
 * default account.
 */
function hasBearer(request: IncomingMessage): boolean {
  const apiKey = request.headers['x-api-key'];
  if ((Array.isArray(apiKey) ? apiKey[0] : apiKey)?.trim()) return true;
  const [scheme, ...rest] = (request.headers.authorization ?? '').split(' ');
  return scheme.toLowerCase() === 'bearer' && rest.join(' ').trim() !== '';
}

function pathOf(request: IncomingMessage): string {
  const url = request.url ?? '/';
  const query = url.indexOf('?');
  return query === -1 ? url : url.slice(0, query);
}

function stamp<K extends keyof AccountSelectingRequest>(
  request: IncomingMessage,
  key: K,
  value: NonNullable<AccountSelectingRequest[K]>,
): void {
  Object.defineProperty(request, key, {
    value,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}
