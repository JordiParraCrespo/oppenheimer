import { describe, expect, it } from 'vitest';
import { PAGINATION } from '../../constants/index';
import { listAutomationRunsQuerySchema } from '../automation.schema';
import { paginationSchema } from '../pagination.schema';

// A page past what Postgres can read as an OFFSET reached the query and
// answered a 500; it is a 400 at the schema, on every offset list and the runs.
describe.each([
  ['an offset list', paginationSchema],
  ['the runs list', listAutomationRunsQuerySchema],
] as const)('the page on %s', (_, schema) => {
  it('takes the last page and refuses the one after it', () => {
    expect(schema.safeParse({ page: String(PAGINATION.MAX_PAGE) }).success).toBe(true);
    expect(schema.safeParse({ page: String(PAGINATION.MAX_PAGE + 1) }).success).toBe(false);
  });

  it('refuses a page that overflows the offset', () => {
    expect(schema.safeParse({ page: '100000000000000000000' }).success).toBe(false);
  });
});
