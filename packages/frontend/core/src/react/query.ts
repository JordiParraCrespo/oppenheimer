import {
  type DefaultError,
  type InfiniteData,
  type QueryKey,
  type UseQueryOptions,
  type UseQueryResult,
  type UseSuspenseInfiniteQueryOptions,
  type UseSuspenseInfiniteQueryResult,
  type UseSuspenseQueryOptions,
  type UseSuspenseQueryResult,
  useQueries as useTanstackQueries,
  useQuery as useTanstackQuery,
  useSuspenseInfiniteQuery as useTanstackSuspenseInfiniteQuery,
  useSuspenseQueries as useTanstackSuspenseQueries,
  useSuspenseQuery as useTanstackSuspenseQuery,
} from '@tanstack/react-query';
import { shareEntities } from './share-entities';

/**
 * TanStack Query's `useQuery`, sharing entities across refetches by default
 * ({@link shareEntities}). Every query hook in a product package's React layer
 * goes through this; `pnpm check:structure` fences TanStack's own
 * `useQuery` and `useQueries` out of those files. A query that must not share
 * passes `structuralSharing: false`.
 */
export function useQuery<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>): UseQueryResult<TData, TError> {
  return useTanstackQuery({ structuralSharing: shareEntities, ...options });
}

/**
 * TanStack Query's `useQueries`, with each entry sharing entities as
 * {@link useQuery} does. Typed as TanStack's own: its generics are a tuple walk
 * over the entries, which this wrapper passes through untouched.
 */
export const useQueries = ((options: { queries: readonly object[] }) =>
  useTanstackQueries({
    ...options,
    queries: options.queries.map((query) => ({ structuralSharing: shareEntities, ...query })),
  } as never)) as typeof useTanstackQueries;

/**
 * TanStack Query's `useSuspenseQuery`, sharing entities as {@link useQuery}
 * does. The component that calls it suspends until the first answer and
 * throws a first failure to the nearest error boundary, so `data` is never
 * `undefined`: loading and failure are drawn by the kit's `QueryState` with
 * no `query` around it. A later failure over data already drawn does not
 * throw; it is `error` on the result, for the reader to show beside the data.
 */
export function useSuspenseQuery<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  options: UseSuspenseQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): UseSuspenseQueryResult<TData, TError> {
  return useTanstackSuspenseQuery({ structuralSharing: shareEntities, ...options });
}

/**
 * TanStack Query's `useSuspenseQueries`, each entry sharing entities as
 * {@link useQuery} does. For a section that draws several reads at once: the
 * entries fetch side by side and the section suspends until every one has
 * answered, where two `useSuspenseQuery` calls would fetch one after the other.
 */
export const useSuspenseQueries = ((options: { queries: readonly object[] }) =>
  useTanstackSuspenseQueries({
    ...options,
    queries: options.queries.map((query) => ({ structuralSharing: shareEntities, ...query })),
  } as never)) as typeof useTanstackSuspenseQueries;

/**
 * TanStack Query's `useSuspenseInfiniteQuery`, sharing entities as
 * {@link useQuery} does: a list read a page at a time, whose next page is
 * `fetchNextPage`. It suspends and throws a first failure as
 * {@link useSuspenseQuery} does; a later page that fails keeps the pages
 * already read, with `isFetchNextPageError` and `error` on the result.
 */
export function useSuspenseInfiniteQuery<
  TQueryFnData = unknown,
  TError = DefaultError,
  TQueryKey extends QueryKey = QueryKey,
  TPageParam = unknown,
>(
  options: UseSuspenseInfiniteQueryOptions<
    TQueryFnData,
    TError,
    InfiniteData<TQueryFnData, TPageParam>,
    TQueryKey,
    TPageParam
  >,
): UseSuspenseInfiniteQueryResult<InfiniteData<TQueryFnData, TPageParam>, TError> {
  return useTanstackSuspenseInfiniteQuery({ structuralSharing: shareEntities, ...options });
}
