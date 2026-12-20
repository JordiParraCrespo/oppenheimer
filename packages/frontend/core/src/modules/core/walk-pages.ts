import { type WalkedPage, walkPages as walk } from '@oppenheimer/shared/paging';
import { AppError, type ErrorDefinition } from './errors';

export type { WalkedPage };

/** What a walk read, and why it ended before the last page (`null` when it did not). */
export interface PageWalk<T> {
  items: T[];
  stoppedShort: Error | null;
}

export interface WalkPagesOptions<T, C> {
  /** Reads the page at `cursor`; the first page is read with `undefined`. */
  readPage(cursor: C | undefined): Promise<WalkedPage<T, C>>;
  /** How many pages the walk reads at most. */
  maxPages: number;
  /** The error `stoppedShort` is built on: a later page failed, or the bound was reached. */
  stoppedShort: ErrorDefinition;
  /** An item whose key was already read is skipped: a row pushed onto the next page mid-walk. */
  keyOf?: (item: T) => string;
}

/**
 * The shared walk (`@oppenheimer/shared/paging`), its stop said as the
 * console says a failure: an {@link AppError} on `options.stoppedShort`, with
 * the failed page's error as its cause when a page failed.
 */
export async function walkPages<T, C>(options: WalkPagesOptions<T, C>): Promise<PageWalk<T>> {
  const { items, stoppedShort } = await walk(options);
  if (!stoppedShort) return { items, stoppedShort: null };
  return {
    items,
    stoppedShort: new AppError(
      options.stoppedShort,
      stoppedShort.reason === 'failed' ? { cause: stoppedShort.cause } : {},
    ),
  };
}
