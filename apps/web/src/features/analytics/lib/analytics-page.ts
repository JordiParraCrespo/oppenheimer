/** How many rows a long Analytics list shows at a time. */
export const ANALYTICS_PAGE_SIZE = 10;

/** One page of a list, with where it sits in the whole. */
export interface AnalyticsPage<T> {
  rows: T[];
  page: number;
  pages: number;
  /** The first and last row shown, counted from 1; both 0 when the list is empty. */
  first: number;
  last: number;
  total: number;
}

/** A page the API answered, as the pager reads it. */
export function breakdownPageOf<Row>(breakdown: {
  rows: Row[];
  page: number;
  limit: number;
  pages: number;
  total: number;
}): AnalyticsPage<Row> {
  const start = (breakdown.page - 1) * breakdown.limit;
  return {
    rows: breakdown.rows,
    page: breakdown.page,
    pages: Math.max(1, breakdown.pages),
    first: breakdown.rows.length ? start + 1 : 0,
    last: start + breakdown.rows.length,
    total: breakdown.total,
  };
}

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
