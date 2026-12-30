import { type WalkOptions, walkPages } from './walk-pages.js';

/** Twenty thousand rows at the largest page: a walk past it is a loop, not a list. */
const EVERY_PAGE_MAX = 200;

export type ReadEveryOptions<T, C> = Omit<WalkOptions<T, C>, 'maxPages'> & { maxPages?: number };

/**
 * The whole of a paged list, or a failure: never a part of it. For a reader
 * that looks a row up, or acts on one being absent, where a list cut short
 * would read as the row not existing. A page that fails throws what it threw,
 * and so does a list longer than the walk reads. A reader that can show a part
 * and say so takes {@link walkPages}.
 */
export async function readEveryPage<T, C>({
  maxPages = EVERY_PAGE_MAX,
  ...options
}: ReadEveryOptions<T, C>): Promise<T[]> {
  const { items, stoppedShort } = await walkPages({ ...options, maxPages });
  if (!stoppedShort) return items;
  if (stoppedShort.reason === 'failed') throw stoppedShort.cause;
  throw new Error(`The list goes on past ${maxPages} pages.`);
}
