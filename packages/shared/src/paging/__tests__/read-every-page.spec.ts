import { describe, expect, it } from 'vitest';
import { readEveryPage } from '../read-every-page.js';

const PAGES: Record<string, { items: string[]; next: string | null }> = {
  first: { items: ['a', 'b'], next: 'second' },
  second: { items: ['b', 'c'], next: 'third' },
  third: { items: ['d'], next: null },
};
const readPage = async (cursor = 'first') => PAGES[cursor];

/**
 * A caller of this looks a row up in what it answers, so a list cut short is
 * a row reported missing. Regression: a failed second page, or a bound,
 * answered as a shorter list.
 */
describe('readEveryPage', () => {
  it('answers every row once, across the pages', async () => {
    expect(await readEveryPage({ readPage, keyOf: (row) => row })).toEqual(['a', 'b', 'c', 'd']);
  });

  it('throws what a later page threw, rather than the pages before it', async () => {
    const failure = new Error('gone');
    const failing = async (cursor?: string) => {
      if (cursor) throw failure;
      return readPage();
    };

    await expect(readEveryPage({ readPage: failing })).rejects.toBe(failure);
  });

  it('throws when the list goes on past the pages it reads', async () => {
    await expect(readEveryPage({ readPage, maxPages: 2 })).rejects.toThrow('past 2 pages');
  });
});
