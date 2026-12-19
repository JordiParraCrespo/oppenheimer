import { AppError, type ErrorDefinition } from './errors';

/** What a walk read, and why it ended before the last page (`null` when it did not). */
export interface PageWalk<T> {
  items: T[];
  stoppedShort: Error | null;
}

/** One page: its items, and the cursor of the next page (`null` after the last). */
export interface WalkedPage<T, C> {
  items: readonly T[];
  next: C | null;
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
 * Reads a paged list page by page, up to `maxPages`. The first page failing
 * is the read failing: it throws. A later page failing keeps what was read
 * and returns it with `stoppedShort` (the failure as its cause), as reaching
 * the bound does. A cursor the walk already sent would loop for ever, so it
 * ends the walk as the last page does.
 */
export async function walkPages<T, C>(options: WalkPagesOptions<T, C>): Promise<PageWalk<T>> {
  const { readPage, maxPages, keyOf } = options;
  const items: T[] = [];
  const seen = new Set<string>();
  const sent = new Set<C>();
  const walk = (stoppedShort: Error | null): PageWalk<T> => ({ items, stoppedShort });

  let cursor: C | undefined;
  for (let page = 1; page <= maxPages; page++) {
    let answer: WalkedPage<T, C>;
    try {
      answer = await readPage(cursor);
    } catch (error) {
      if (page === 1) throw error;
      return walk(new AppError(options.stoppedShort, { cause: error }));
    }
    for (const item of answer.items) {
      if (keyOf) {
        const key = keyOf(item);
        if (seen.has(key)) continue;
        seen.add(key);
      }
      items.push(item);
    }
    if (cursor !== undefined) sent.add(cursor);
    if (answer.next === null || sent.has(answer.next)) return walk(null);
    cursor = answer.next;
  }
  return walk(new AppError(options.stoppedShort));
}
