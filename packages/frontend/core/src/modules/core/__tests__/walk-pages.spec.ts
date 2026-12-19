import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../errors';
import { walkPages } from '../walk-pages';

/**
 * A list walked page by page (the Inbox's open reports, its failed runs) must
 * neither pass a failure off as an answer nor drop what it read. What breaks
 * without this policy: a first page failing drawn as an empty Inbox, a later
 * one throwing away the pages already read, a server that repeats a cursor
 * looping the walk for ever, or a walk past its bound never saying so.
 */

const STOPPED_SHORT = { code: 'TEST_STOPPED_SHORT', message: 'Not everything could be loaded' };

type Page = { items: string[]; next: string | null };

function pages(...answers: Array<Page | Error>) {
  const readPage = vi.fn<(cursor: string | undefined) => Promise<Page>>();
  for (const answer of answers) {
    if (answer instanceof Error) readPage.mockRejectedValueOnce(answer);
    else readPage.mockResolvedValueOnce(answer);
  }
  return readPage;
}

describe('walkPages', () => {
  it('follows each next cursor to the last page and says it did not stop short', async () => {
    const readPage = pages({ items: ['a', 'b'], next: 'c1' }, { items: ['c'], next: null });

    const walk = await walkPages({ readPage, maxPages: 5, stoppedShort: STOPPED_SHORT });

    expect(readPage.mock.calls).toEqual([[undefined], ['c1']]);
    expect(walk).toEqual({ items: ['a', 'b', 'c'], stoppedShort: null });
  });

  it('throws when the first page fails: there is nothing to keep', async () => {
    const failure = new Error('down');

    await expect(
      walkPages({ readPage: pages(failure), maxPages: 5, stoppedShort: STOPPED_SHORT }),
    ).rejects.toBe(failure);
  });

  it('keeps what it read when a later page fails, stopping short with the failure as cause', async () => {
    const failure = new Error('down');
    const readPage = pages({ items: ['a'], next: 'c1' }, failure);

    const walk = await walkPages({ readPage, maxPages: 5, stoppedShort: STOPPED_SHORT });

    expect(walk.items).toEqual(['a']);
    expect(walk.stoppedShort).toBeInstanceOf(AppError);
    expect(walk.stoppedShort).toMatchObject({ code: 'TEST_STOPPED_SHORT', cause: failure });
  });

  it('stops short at its bound, having read no page past it', async () => {
    const readPage = pages(
      { items: ['a'], next: 'c1' },
      { items: ['b'], next: 'c2' },
      { items: ['c'], next: 'c3' },
    );

    const walk = await walkPages({ readPage, maxPages: 2, stoppedShort: STOPPED_SHORT });

    expect(readPage).toHaveBeenCalledTimes(2);
    expect(walk.items).toEqual(['a', 'b']);
    expect(walk.stoppedShort).toMatchObject({ code: 'TEST_STOPPED_SHORT' });
    expect((walk.stoppedShort as Error).cause).toBeUndefined();
  });

  it('ends at a cursor it already sent instead of looping', async () => {
    const readPage = pages(
      { items: ['a'], next: 'c1' },
      { items: ['b'], next: 'c2' },
      { items: ['c'], next: 'c1' },
    );

    const walk = await walkPages({ readPage, maxPages: 50, stoppedShort: STOPPED_SHORT });

    expect(readPage).toHaveBeenCalledTimes(3);
    expect(walk).toEqual({ items: ['a', 'b', 'c'], stoppedShort: null });
  });

  it('reads an item once when it shows up again on a later page, given its key', async () => {
    const readPage = pages({ items: ['a', 'b'], next: 'c1' }, { items: ['b', 'c'], next: null });

    const walk = await walkPages({
      readPage,
      maxPages: 5,
      stoppedShort: STOPPED_SHORT,
      keyOf: (item) => item,
    });

    expect(walk.items).toEqual(['a', 'b', 'c']);
  });
});
