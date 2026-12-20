/** One page: its items, and the cursor of the next page (`null` after the last). */
export interface WalkedPage<T, C> {
  items: readonly T[];
  next: C | null;
}

/**
 * Why a walk ended before the last page: it read `maxPages` and another was
 * there (`bound`), or a page after the first failed (`failed`, with what it
 * threw).
 */
export type WalkStop = { reason: 'bound' } | { reason: 'failed'; cause: unknown };

/** What a walk read, and why it ended before the last page (`null` when it did not). */
export interface WalkResult<T> {
  items: T[];
  stoppedShort: WalkStop | null;
}

export interface WalkOptions<T, C> {
  /** Reads the page at `cursor`; the first page is read with `undefined`. */
  readPage(cursor: C | undefined): Promise<WalkedPage<T, C>>;
  /** How many pages the walk reads at most. */
  maxPages: number;
  /** An item whose key was already read is skipped: a row pushed onto the next page mid-walk. */
  keyOf?: (item: T) => string;
}

/**
 * Reads a paged list page by page, up to `maxPages`: the one walk the console
 * and `opp` both take. The first page failing is the read failing: it
 * throws. A later page failing keeps what was read and returns it with
 * `stoppedShort` saying so, as reaching the bound does. A cursor the walk
 * already sent would loop for ever, so it ends the walk as the last page does.
 */
export async function walkPages<T, C>(options: WalkOptions<T, C>): Promise<WalkResult<T>> {
  const { readPage, maxPages, keyOf } = options;
  const items: T[] = [];
  const seen = new Set<string>();
  const sent = new Set<C>();
  const walk = (stoppedShort: WalkStop | null): WalkResult<T> => ({ items, stoppedShort });

  let cursor: C | undefined;
  for (let page = 1; page <= maxPages; page++) {
    let answer: WalkedPage<T, C>;
    try {
      answer = await readPage(cursor);
    } catch (cause) {
      if (page === 1) throw cause;
      return walk({ reason: 'failed', cause });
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
  return walk({ reason: 'bound' });
}

/**
 * The page a numbered walk reads after `page`: the next while `page` is
 * before the last the list counted (`pages`) and still held something, else
 * none. An empty page ends it even when the count says more: rows removed
 * between two pages shrink the list under the walk.
 */
export function nextNumberedPage(
  page: number,
  answer: { items: readonly unknown[]; pages: number },
): number | null {
  return answer.items.length > 0 && page < answer.pages ? page + 1 : null;
}
