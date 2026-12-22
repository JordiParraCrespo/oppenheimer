import type { IncomingHttpHeaders } from 'node:http';
import {
  AppError,
  type AppErrorOptions,
  type NamedAppErrorClass,
  namedErrorClass,
} from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';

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
 * Low-level shaping helpers for the module mappers. Better Auth's `auth.api.*`
 * returns broad, strongly-typed objects; the mappers accept `unknown` and use
 * these to narrow once, so services never carry `as`-casts.
 */
export type UnknownRecord = Record<string, unknown>;

export function asRecord(value: unknown): UnknownRecord {
  return typeof value === 'object' && value !== null ? (value as UnknownRecord) : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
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

/** Unwrap a single-object envelope (e.g. `{ member: {...} }`); otherwise return the value itself. */
export function unwrap(value: unknown, key: string): unknown {
  const record = asRecord(value);
  return key in record ? record[key] : value;
}

/** Unwrap an array envelope (e.g. `{ members: [...] }`); otherwise coerce the value to an array. */
export function unwrapArray(value: unknown, key: string): unknown[] {
  const record = asRecord(value);
  return key in record ? asArray(record[key]) : asArray(value);
}

/** What a Better Auth `APIError` carries, once narrowed. */
export interface BetterAuthFailure {
  /** Better Auth's own `SCREAMING_SNAKE_CASE` code, when it set one. */
  upstreamCode?: string;
  /** Better Auth's English explanation, used as the problem `detail`. */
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
 * neither of which its public type surfaces, so read them through `asRecord`.
 */
function readApiError(err: APIError): BetterAuthFailure {
  const e = asRecord(err);
  const body = asRecord(e.body);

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

/** Builds the error of a catalog entry a mapper picked. */
type CatalogRaiser = (definition: ErrorDefinition, options: AppErrorOptions) => AppError;

/**
 * A named class for every entry of a façade's catalog, and the `raise` that builds
 * the class of whichever entry a {@link BetterAuthErrorMapper} picked. A façade learns
 * at run time which entry it raises, so its classes come from the whole catalog
 * instead of being named one by one.
 */
export function namedCatalogErrors<Key extends string>(
  prefix: string,
  catalog: Readonly<Record<Key, ErrorDefinition>>,
): { classes: Readonly<Record<Key, NamedAppErrorClass>>; raise: CatalogRaiser } {
  const keys = Object.keys(catalog) as Key[];
  const classes = Object.fromEntries(
    keys.map((key) => [key, namedErrorClass(prefix, key, catalog[key])]),
  ) as Record<Key, NamedAppErrorClass>;
  const byCode = new Map(keys.map((key) => [catalog[key].code, classes[key]]));

  return {
    classes,
    raise: (definition, options) => {
      const Named = byCode.get(definition.code);
      return Named ? new Named(options) : new AppError(definition, options);
    },
  };
}

/**
 * Builds the `invoke` helper a façade module wraps every `auth.api.*` call in.
 *
 * The mapper folds Better Auth's `APIError` onto a catalog
 * {@link ErrorDefinition}, so the response is a problem document with a
 * documented `code`, like any `AppError`. A bare `HttpException` would not do:
 * `AllExceptionsFilter` reads no `code` off one, leaving a client nothing to
 * branch on. Better Auth's code becomes the `upstreamCode` extension member and
 * its message the problem `detail`.
 *
 * ```ts
 * const { raise } = namedCatalogErrors('Organization', OrganizationErrors);
 * const invokeOrganizationApi = betterAuthInvoker(mapOrganizationError, raise);
 * const org = await invokeOrganizationApi(() => auth.api.createOrganization({ … }));
 * ```
 */
export function betterAuthInvoker(
  mapper: BetterAuthErrorMapper,
  raise: CatalogRaiser = (definition, options) => new AppError(definition, options),
) {
  return async function invoke<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof APIError) {
        const failure = readApiError(err);
        throw raise(mapper(failure), {
          detail: failure.message,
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
