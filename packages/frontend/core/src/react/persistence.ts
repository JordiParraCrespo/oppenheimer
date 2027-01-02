'use client';

import { Duration } from '@oppenheimer/shared/time';
import type { Query, QueryClient } from '@tanstack/query-core';
import { CORE_CONFIG } from '../config';
import { capabilitiesKeys } from './capabilities.queries';
import { featureFlagKeys } from './feature-flags.queries';
import { PERSIST_META } from './persist-meta';
import { authKeys } from './query-keys';

/**
 * How long a restored cache entry stays usable before the persister throws it
 * away. Entries older than this are dropped on restore, so a user who comes
 * back after a week never sees week-old data flash on screen.
 */
export const QUERY_PERSIST_MAX_AGE = Duration.days(1).toMilliseconds();

/**
 * Features whose queries reach storage, whatever the product: the flags the
 * console renders with before the API answers (a failed fetch keeps the last
 * good set), and the deployment's capabilities. Both are plain JSON, which is
 * what a restore gives back: an entity class comes back as a plain object,
 * its `Date`s as strings, so a feature whose reads are entities stays out.
 * The cache's owner marker ({@link cacheOwnerKey}) is always kept.
 *
 * Everything else stays out of storage unless it says otherwise: a product
 * adds its plain-data features through `persistedFeatures` when the app
 * builds its persist options (`CONSUMER_PERSISTED_FEATURES` in
 * `@oppenheimer/frontend-consumer` is the list `apps/web` passes), and one
 * read inside any feature can opt in with {@link PERSIST_META} (the signed-in
 * user's permissions, so the nav does not wait on a warm start). A feature
 * added tomorrow is not stored until someone decides it should be.
 */
const KERNEL_PERSISTED_FEATURES: readonly string[] = [
  featureFlagKeys.all[0],
  capabilitiesKeys.all[0],
];

function optsIn(query: Query): boolean {
  return query.meta?.persist === PERSIST_META.persist;
}

export interface QueryPersistConfig {
  /** Feature key prefixes (the first segment of a query key) whose plain-data reads may be stored. */
  persistedFeatures?: readonly string[];
}

/**
 * Only successful queries are persisted — restoring an error or a pending
 * fetch would replay a failure the user has already moved past. The feature
 * segment is the first entry of every key factory, which is what makes a
 * per-feature allow-list possible.
 *
 * A feature that is not listed may hold one read that is safe to keep:
 * counts and dates inside a feature that otherwise holds private code. That
 * read says so itself, with `meta: PERSIST_META`, rather than being moved to
 * a key of its own: splitting one feature's key so a storage policy could see
 * the halves left two roots for every later invalidation to remember.
 */
export function shouldDehydrateQuery(
  query: Query,
  persistedFeatures: readonly string[] = KERNEL_PERSISTED_FEATURES,
): boolean {
  if (query.state.status !== 'success') return false;

  const [feature] = query.queryKey;
  if (typeof feature !== 'string') return false;
  if (feature === cacheOwnerKey[0]) return true;
  if (persistedFeatures.includes(feature)) return true;
  return optsIn(query);
}

/**
 * The user a persisted cache belongs to. Persisted like any other successful
 * query, so it travels with the cache it describes.
 */
export const cacheOwnerKey = ['cacheOwner'] as const;

/**
 * A persisted cache outlives its session (expired, server-revoked, or a tab
 * closed before the persister's throttled write after logout), so the next
 * boot could hydrate the previous user's permissions and `organizations` entries and
 * flash them to the next person on that browser.
 *
 * So each session restore reconciles the cache against the signed-in user:
 * same user, keep it; anyone else, nobody, or no owner recorded, drop every
 * non-`auth` entry (`auth` holds the session query driving this call). Called
 * from `useSessionRestore`'s `queryFn`, before the app's gate renders, so no
 * component ever observes another user's data.
 */
export function reconcileCacheOwner(queryClient: QueryClient, ownerId: string | null): void {
  const previousOwnerId = queryClient.getQueryData<string>(cacheOwnerKey) ?? null;
  if (ownerId !== null && previousOwnerId === ownerId) return;

  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== authKeys.all[0],
  });

  if (ownerId !== null) queryClient.setQueryData(cacheOwnerKey, ownerId);
}

/**
 * Increment when the persistence policy changes in a way that makes an
 * already-stored cache unsafe to hydrate, or changes the shape of a persisted
 * key so an old entry would sit in storage that nothing reads.
 */
const QUERY_PERSIST_REVISION = 6;

/**
 * Persistence options every app shares. The app supplies the platform's
 * `persister` (localStorage on web) and spreads this in.
 *
 * `buster` combines the app version with the cache-policy revision: releases
 * drop incompatible response shapes, while a policy fix can invalidate unsafe
 * entries before the next version bump.
 *
 * No write is stored: one restored after a reload has no function to send it
 * with, and would stand in its queue (`scope`) for good, holding back the rest.
 */
export function createQueryPersistOptions(appVersion: string, config: QueryPersistConfig = {}) {
  const persisted = [...KERNEL_PERSISTED_FEATURES, ...(config.persistedFeatures ?? [])];
  return {
    maxAge: QUERY_PERSIST_MAX_AGE,
    buster: `${appVersion}:${QUERY_PERSIST_REVISION}`,
    dehydrateOptions: {
      shouldDehydrateQuery: (query: Query) => shouldDehydrateQuery(query, persisted),
      shouldDehydrateMutation: () => false,
    },
  };
}

/**
 * Query defaults every app shares. `gcTime` is pinned to the persist window:
 * it must be **at least** `maxAge`, because React Query garbage-collects an
 * unused query after `gcTime` and a collected query is not written to storage,
 * so a shorter one would silently persist nothing. `staleTime` is per-app
 * because "how stale is too stale" depends on how long the app's screens stay
 * open.
 */
export function defaultQueryClientOptions(staleTime: number) {
  return {
    queries: {
      staleTime,
      gcTime: QUERY_PERSIST_MAX_AGE,
      retry: CORE_CONFIG.query.retries,
    },
  };
}
