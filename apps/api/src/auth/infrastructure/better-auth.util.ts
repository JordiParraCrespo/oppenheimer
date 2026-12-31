import type { IncomingHttpHeaders } from 'node:http';
import type { CatalogRaiser } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import { type OrganizationId, offsetInstantSchema, type UserId } from '@oppenheimer/shared';
import { listOf, recordOf } from '@oppenheimer/shared/json';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';

/**
 * Helpers for the delegating façade modules (organizations, admin, profile)
 * that expose Better Auth plugin operations as first-class NestJS REST
 * endpoints. The modules call `auth.api.*` server methods rather than
 * re-implementing writes to the Better-Auth-owned tables.
 */

export function betterAuthHeaders(headers: IncomingHttpHeaders): Headers {
  return fromNodeHeaders(headers);
}

/**
 * Better Auth types the ids of its rows as any text. They come from `uuid`
 * columns, so only that they are text is checked: a stricter schema would be a
 * new refusal in the middle of a sign-in or a revocation.
 */
const userIdText = z.string().brand<'UserId'>();
const organizationIdText = z.string().brand<'OrganizationId'>();

export function isUserId(value: unknown): value is UserId {
  return userIdText.safeParse(value).success;
}

export function userIdOf(id: string): UserId {
  return userIdText.parse(id);
}

export function organizationIdOf(id: string): OrganizationId {
  return organizationIdText.parse(id);
}

/**
 * A timestamp Better Auth hands back (a `Date` from its adapter, or the ISO
 * string it serialised) as an ISO string to the millisecond. `String(date)`
 * drops the milliseconds, which a comparison with a cutoff in the same second
 * gets wrong. Anything else answers empty: an unknown time.
 */
export function isoTimeOf(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  return typeof value === 'string' ? value : '';
}

/**
 * Unwrap a single-object envelope (e.g. `{ member: {...} }`); otherwise return
 * the value itself. What `auth.api.*` answers reaches a mapper as `unknown`,
 * which narrows it once, with these and `@oppenheimer/shared/json`.
 */
export function unwrap(value: unknown, key: string): unknown {
  const record = recordOf(value);
  return key in record ? record[key] : value;
}

/** Unwrap an array envelope (e.g. `{ members: [...] }`); otherwise coerce the value to an array. */
export function unwrapArray(value: unknown, key: string): unknown[] {
  const record = recordOf(value);
  return key in record ? listOf(record[key]) : listOf(value);
}

/** An id as text; Better Auth's own type also allows a numeric one. */
function idOf(value: unknown): string | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? String(value) : undefined;
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** A `Date` from the adapter, or the ISO text of one that was serialised. */
function dateOf(value: unknown): Date | undefined {
  const isoText = offsetInstantSchema.safeParse(value);
  const date = isoText.success ? new Date(isoText.data) : value;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : undefined;
}

type FieldReader<T> = (record: Record<string, unknown>, field: string) => T;

/**
 * Reads the fields a Better Auth answer must have. A mapper that coerced them
 * would answer a missing id as the text `"undefined"` and a missing date as
 * null. `failure` is the module's own upstream failure; its cause names the
 * field and never the value, which may be personal or a session's token. The
 * `OrNull` readers answer null for an absent value and refuse a malformed one.
 */
export function betterAuthFields(failure: (cause: Error) => Error) {
  const required =
    <T>(parse: (value: unknown) => T | undefined): FieldReader<T> =>
    (record, field) => {
      const parsed = parse(record[field]);
      if (parsed === undefined) {
        throw failure(new Error(`Better Auth answered no usable "${field}"`));
      }
      return parsed;
    };
  const orNull =
    <T>(read: FieldReader<T>): FieldReader<T | null> =>
    (record, field) =>
      record[field] == null ? null : read(record, field);

  const id = required(idOf);
  const userId = required((value) => userIdText.safeParse(idOf(value)).data);
  const organizationId = required((value) => organizationIdText.safeParse(idOf(value)).data);
  const date = required(dateOf);
  return {
    id,
    userId,
    organizationId,
    idOrNull: orNull(id),
    text: required(textOf),
    date,
    dateOrNull: orNull(date),
  };
}

/** What a Better Auth `APIError` carries, once narrowed. */
export interface BetterAuthFailure {
  /** Better Auth's own `SCREAMING_SNAKE_CASE` code, when it set one. */
  upstreamCode?: string;
  /** Better Auth's English explanation, kept for the log and never sent to the client. */
  message?: string;
  status: number;
}

/**
 * Folds a Better Auth failure onto an entry in the calling module's error
 * catalog — see `organizations/infrastructure/organization-error.util.ts`.
 */
export type BetterAuthErrorMapper = (failure: BetterAuthFailure) => ErrorDefinition;

/**
 * An `APIError` carries an HTTP `statusCode` and a `body` (`{ message, code }`),
 * neither of which its public type surfaces, so read them through `recordOf`.
 */
function readApiError(err: APIError): BetterAuthFailure {
  const e = recordOf(err);
  const body = recordOf(e.body);

  return {
    upstreamCode: typeof body.code === 'string' ? body.code : undefined,
    message:
      typeof body.message === 'string'
        ? body.message
        : typeof e.message === 'string'
          ? e.message
          : undefined,
    status: typeof e.statusCode === 'number' ? e.statusCode : 500,
  };
}

/** Better Auth's own code on an `APIError`, when it set one. */
export function upstreamCodeOf(err: APIError): string | undefined {
  return readApiError(err).upstreamCode;
}

/**
 * Builds the `invoke` helper a façade module wraps every `auth.api.*` call in.
 *
 * The mapper folds Better Auth's `APIError` onto a catalog
 * {@link ErrorDefinition}, so the response is a problem document with a
 * documented `code`, like any `AppError`. A bare `HttpException` would not do:
 * `AllExceptionsFilter` reads no `code` off one, leaving a client nothing to
 * branch on. Better Auth's code becomes the `upstreamCode` extension member and
 * its English sentence stays out of the document, in `cause` and `upstreamMessage`.
 *
 * ```ts
 * const { raise } = namedCatalogErrors('Organization', OrganizationErrors);
 * const invokeOrganizationApi = betterAuthInvoker(mapOrganizationError, raise);
 * const org = await invokeOrganizationApi(() => auth.api.createOrganization({ … }));
 * ```
 */
export function betterAuthInvoker(mapper: BetterAuthErrorMapper, raise: CatalogRaiser) {
  return async function invoke<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof APIError) {
        const failure = readApiError(err);
        throw raise(mapper(failure), {
          upstreamMessage: failure.message,
          extensions: failure.upstreamCode ? { upstreamCode: failure.upstreamCode } : undefined,
          cause: err,
        });
      }

      // Not an `APIError` at all — a transport failure, or a bug in the plugin.
      // The module's own upstream-failure entry keeps it inside the catalog;
      // the filter blanks the detail of a 5xx, so the cause only reaches the log.
      throw raise(mapper({ status: 500 }), { cause: err });
    }
  };
}

/**
 * One display name as the `firstName` and `lastName` every account row must
 * have, for the ways in that ask for one name: an OAuth provider's profile and
 * an administrator creating an account.
 */
export function splitName(name?: string | null): { firstName: string; lastName: string } {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'User', lastName: '' };
  const [firstName, ...rest] = parts;
  return { firstName, lastName: rest.join(' ') };
}
