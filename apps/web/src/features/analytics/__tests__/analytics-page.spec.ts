// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { narrowed, pageOf } from '../lib/analytics-page';

const rows = Array.from({ length: 23 }, (_, i) => i + 1);

describe('pageOf', () => {
  it('shows ten rows and says where they sit, so a list of 500 sessions is not drawn whole', () => {
    expect(pageOf(rows, 2)).toMatchObject({
      rows: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
      page: 2,
      pages: 3,
      first: 11,
      last: 20,
      total: 23,
    });
  });

  it('ends the last page on the last row, not on a full page', () => {
    expect(pageOf(rows, 3)).toMatchObject({ rows: [21, 22, 23], first: 21, last: 23 });
  });

  it('shows the last page for a page past the end, so a narrower range never reads as empty', () => {
    expect(pageOf(rows, 9)).toMatchObject({ page: 3, rows: [21, 22, 23] });
  });

  it('reads an empty list as one page with nothing on it', () => {
    expect(pageOf([], 4)).toEqual({ rows: [], page: 1, pages: 1, first: 0, last: 0, total: 0 });
  });
});

describe('narrowed', () => {
  it('keeps the rest of the address and drops the page, so a narrower list opens on page one', () => {
    expect(narrowed({ range: 'd30', group: 'tasks', page: 3 }, { range: 'd7' })).toEqual({
      range: 'd7',
      group: 'tasks',
      page: undefined,
    });
  });
});
