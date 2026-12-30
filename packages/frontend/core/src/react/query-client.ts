'use client';

import {
  hashKey,
  type Mutation,
  MutationCache,
  type MutationOptions,
  type MutationState,
  QueryCache,
  QueryClient,
  type QueryClientConfig,
} from '@tanstack/query-core';
import { CORE_CONFIG } from '../config';
import { ACCOUNT_NOT_SIGNED_IN_CODE } from '../modules/active-account/active-account.errors';
import { tabAccountId } from '../modules/active-account/active-account.state';
import type { ErrorReportContext } from '../modules/error-reporting/error-reporting.client';
import { defaultQueryClientOptions } from './persistence';
import { authKeys } from './query-keys';

/**
 * The query client every app builds, and the two policies it applies to every
 * failure it sees. Both read the failure's HTTP `status`, so both depend on
 * one contract: a query or mutation function rejects with the status the
 * server answered. Repositories hold it by going through `unwrap` /
 * `unwrapBody` (`@oppenheimer/frontend-core`), which keep the status on the
 * `AppError` they throw, and Better Auth's client keeps it on its own error. A
 * rejection with no status — a request that got no answer — is treated as
 * exactly that.
 */

/** What the expiry needs from the app: the one call that ends the session. */
export interface SessionExpiryTarget {
  auth: { expireSession(): boolean };
  /**
   * Where a query or mutation that failed for a reason of ours is reported
   * (`ErrorReportingService`, which drops a request failure: the API
   * reports its own 5xx, and a 4xx is a refusal, not a bug).
   */
  errors?: { capture(error: unknown, context?: ErrorReportContext): unknown };
  /**
   * The tab's account. A 401 that names it as signed out of the device
   * (`AUTH_003`) moves the tab to another account rather than ending it all;
   * only when none is left is the session expired.
   */
  activeAccount?: { recover(): Promise<unknown> };
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status } = error as { status?: unknown };
  return typeof status === 'number' ? status : undefined;
}

function isUnauthorized(error: unknown): boolean {
  return statusOf(error) === 401;
}

function isAccountGone(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === ACCOUNT_NOT_SIGNED_IN_CODE
  );
}

/**
 * A mutation that itself moves the tab to another account (signing in,
 * logging out): its callbacks run whatever account the tab is on when it
 * settles. Passed as the mutation's `meta`.
 */
export const ACROSS_ACCOUNTS = { acrossAccounts: true } as const;

/**
 * A sign-in or a sign-up: it moves the tab like {@link ACROSS_ACCOUNTS}, and
 * a 401 it gets is a credential refused, not the tab's session ending. A tab
 * adding another account stays signed in as the one it has.
 */
export const SIGNS_IN = { acrossAccounts: true, signsIn: true } as const;

type MutationCallbacks = Pick<
  MutationOptions<unknown, unknown, unknown, unknown>,
  'onSuccess' | 'onError' | 'onSettled'
>;

/**
 * Every mutation belongs to the account the tab was on when it was sent. If
 * the tab has switched by the time it settles, its own `onSuccess`,
 * `onError` and `onSettled` do not run: a cache update or an optimistic
 * rollback written then would land in the next account's cache. A mutation
 * whose `meta` is {@link ACROSS_ACCOUNTS} keeps them.
 *
 * Bound where every mutation is built, so no hook has to remember it; an
 * observer that hands the mutation new options on a render goes through the
 * same binding.
 */
class AccountBoundMutationCache extends MutationCache {
  override build<TData, TError, TVariables, TOnMutateResult>(
    client: QueryClient,
    options: MutationOptions<TData, TError, TVariables, TOnMutateResult>,
    state?: MutationState<TData, TError, TVariables, TOnMutateResult>,
  ): Mutation<TData, TError, TVariables, TOnMutateResult> {
    const sentAs = tabAccountId();
    const bind = <T extends MutationCallbacks>(next: T): T => {
      if ((next as { meta?: Record<string, unknown> }).meta?.acrossAccounts) return next;
      const guard = <F extends ((...args: never[]) => unknown) | undefined>(callback: F): F =>
        (callback &&
          ((...args: Parameters<NonNullable<F>>) =>
            tabAccountId() === sentAs ? callback(...args) : undefined)) as F;
      return {
        ...next,
        onSuccess: guard(next.onSuccess),
        onError: guard(next.onError),
        onSettled: guard(next.onSettled),
      };
    };
    const mutation = super.build(
      client,
      bind(options as MutationCallbacks) as typeof options,
      state,
    );
    const setOptions = mutation.setOptions.bind(mutation);
    mutation.setOptions = (next) => setOptions(bind(next as MutationCallbacks) as typeof next);
    return mutation;
  }
}

/**
 * The mutation cache every app's query client takes, for a client built
 * without {@link createQueryClient} (the phone app's): each mutation bound to
 * the account it was sent as.
 */
export function createAccountBoundMutationCache(
  config?: ConstructorParameters<typeof MutationCache>[0],
): MutationCache {
  return new AccountBoundMutationCache(config);
}

/**
 * Every query's hash names the account it was asked as, so an answer to a
 * request made as one account lands in that account's entry and is never
 * read by a tab that has switched to another. The key itself is unchanged:
 * callers, invalidations and filters keep the keys they use.
 */
function accountQueryKeyHash(queryKey: readonly unknown[]): string {
  return hashKey([tabAccountId(), ...queryKey]);
}

/**
 * A refusal the server explained (a 4xx) will be refused again: retrying a
 * 404, a 403 or a 401 only delays the error by a round-trip. A server error
 * (5xx) or a request that never got an answer (no status) gets one more try.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const status = statusOf(error);
  if (status !== undefined && status < 500) return false;
  return failureCount < CORE_CONFIG.query.retries;
}

/**
 * Forgetting the cache keeps the next person to sign in on this tab from
 * seeing the previous account's sessions and projects before their own
 * arrive — a logout clears it too. The session query is spared, as
 * `reconcileCacheOwner` spares it, because it is the record of who is signed in.
 *
 * Does nothing while the store says nobody is signed in, so a 401 on the
 * sign-in screens — a wrong password, not an expired session — leaves them
 * and their cache alone.
 */
export function expireSession(app: SessionExpiryTarget, queryClient: QueryClient): void {
  if (!app.auth.expireSession()) return;
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== authKeys.all[0] });
}

/**
 * The client, with {@link defaultQueryClientOptions}, the retry policy, and a
 * cache that expires the session on the first 401 any query or mutation sees
 * and reports any failure that is a bug of ours.
 */
export function createQueryClient(
  app: SessionExpiryTarget,
  staleTime: number = CORE_CONFIG.query.staleTimeMs,
): QueryClient {
  const onError = (error: unknown, kind: 'query' | 'mutation', meta?: Record<string, unknown>) => {
    if (meta?.signsIn && isUnauthorized(error)) return;
    if (isAccountGone(error) && app.activeAccount) {
      // A list that could not be read leaves the tab as it is: the next
      // request that names the account is refused again and tries again.
      void app.activeAccount.recover().then(
        (next) => next || expireSession(app, queryClient),
        () => {},
      );
    } else if (isUnauthorized(error)) expireSession(app, queryClient);
    else app.errors?.capture(error, { tags: { 'query.kind': kind } });
  };
  const defaults = defaultQueryClientOptions(staleTime);
  const config: QueryClientConfig = {
    queryCache: new QueryCache({ onError: (error) => onError(error, 'query') }),
    mutationCache: createAccountBoundMutationCache({
      onError: (error, _variables, _result, mutation) => onError(error, 'mutation', mutation.meta),
    }),
    defaultOptions: {
      ...defaults,
      queries: {
        ...defaults.queries,
        retry: shouldRetryQuery,
        queryKeyHashFn: accountQueryKeyHash,
      },
    },
  };
  const queryClient = new QueryClient(config);
  return queryClient;
}
