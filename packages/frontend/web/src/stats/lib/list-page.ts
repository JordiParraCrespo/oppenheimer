/** One page of a long list, with where it sits in the whole. */
export interface ListPage<T> {
  rows: T[];
  page: number;
  pages: number;
  /** The first and last row shown, counted from 1; both 0 when the list is empty. */
  first: number;
  last: number;
  total: number;
}

/** A page the API answered, as the pager reads it. */
export function listPageOf<Row>(answer: {
  rows: Row[];
  page: number;
  limit: number;
  pages: number;
  total: number;
}): ListPage<Row> {
  const start = (answer.page - 1) * answer.limit;
  return {
    rows: answer.rows,
    page: answer.page,
    pages: Math.max(1, answer.pages),
    first: answer.rows.length ? start + 1 : 0,
    last: start + answer.rows.length,
    total: answer.total,
  };
}
