/** How many rows a long Analytics list shows at a time. */
export const ANALYTICS_PAGE_SIZE = 10;

/**
 * The address after a change to what a long list holds (the range, the
 * project, the grouping): the change, and the list back on its first page, so
 * no setter has to remember to drop the page itself.
 */
export function narrowed<Search extends object, Change extends object>(
  previous: Search,
  change: Change,
): Search & Change & { page: undefined } {
  return { ...previous, ...change, page: undefined };
}
