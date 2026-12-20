/**
 * `GET /pulls` reads its query through this schema. A NUL reached Postgres as
 * a text parameter, which it refuses, so a search was a 500; a search past
 * the cap or a page past the limit would be a scan the queue does not need.
 */
import { describe, expect, it } from 'vitest';
import {
  PULL_REQUESTS_MAX_LIMIT,
  PULL_REQUESTS_PAGE_SIZE,
  PULL_REQUESTS_QUERY_MAX,
  pullRequestsQuerySchema,
} from '../pull-request.schema.js';

describe('pullRequestsQuerySchema', () => {
  it('opens on the whole queue, first page, at the page size', () => {
    expect(pullRequestsQuerySchema.parse({})).toMatchObject({
      scope: 'all',
      page: 1,
      limit: PULL_REQUESTS_PAGE_SIZE,
    });
  });

  it('drops a NUL from the search and trims it', () => {
    expect(pullRequestsQuerySchema.parse({ q: ' fix\u0000 50% ' }).q).toBe('fix 50%');
  });

  it('refuses a search past the cap and a page past the limit', () => {
    expect(
      pullRequestsQuerySchema.safeParse({ q: 'a'.repeat(PULL_REQUESTS_QUERY_MAX + 1) }).success,
    ).toBe(false);
    expect(
      pullRequestsQuerySchema.safeParse({ limit: String(PULL_REQUESTS_MAX_LIMIT + 1) }).success,
    ).toBe(false);
    expect(pullRequestsQuerySchema.safeParse({ lane: 'slow' }).success).toBe(false);
  });
});
