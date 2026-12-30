import type { InfiniteData } from '@tanstack/react-query';

/** What a list read a page at a time hands its screen. */
export interface LoadMore<T> {
  /** Every row read so far, each once. */
  rows: T[];
  /** How many the list holds in all, read or not. */
  total: number;
  hasMore: boolean;
  /** Reads the next page; a click while one is on its way does nothing. */
  loadMore: () => void;
  loadingMore: boolean;
  /** The next page failed: the rows read stay, and Load more tries again. */
  moreError: Error | null;
  /** A refetch failed over the rows on screen. */
  error: Error | null;
}

interface PagedQuery<TPage> {
  data: InfiniteData<TPage, unknown> | undefined;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  isRefetchError: boolean;
  error: Error | null;
  fetchNextPage: () => Promise<unknown>;
}

/**
 * A list read a page at a time (`useInfiniteQuery`), as its screen draws it.
 * A row a write elsewhere pushed onto the next page is drawn once.
 */
export function loadMoreOf<T, TPage extends { items: T[]; total: number | null }>(
  query: PagedQuery<TPage>,
  keyOf: (row: T) => string,
): LoadMore<T> {
  const pages = query.data?.pages ?? [];
  const seen = new Set<string>();
  return {
    rows: pages
      .flatMap((page) => page.items)
      .filter((row) => {
        const key = keyOf(row);
        return !seen.has(key) && Boolean(seen.add(key));
      }),
    // The first page carries the count; a list walked by cursor counts only that one.
    total: pages[0]?.total ?? 0,
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    moreError: query.isFetchNextPageError ? query.error : null,
    error: query.isRefetchError ? query.error : null,
  };
}

/** The next page's number, until the last is read. */
export function nextPageOf(page: { page: number; pages: number }): number | undefined {
  return page.page < page.pages ? page.page + 1 : undefined;
}
