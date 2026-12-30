// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { narrowed } from '../lib/analytics-page';

describe('narrowed', () => {
  it('keeps the rest of the address and drops the page, so a narrower list opens on page one', () => {
    expect(narrowed({ range: 'd30', group: 'tasks', page: 3 }, { range: 'd7' })).toEqual({
      range: 'd7',
      group: 'tasks',
      page: undefined,
    });
  });
});
