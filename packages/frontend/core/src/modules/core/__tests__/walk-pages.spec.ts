import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../errors';
import { walkPages } from '../walk-pages';

/**
 * The walk itself is the shared one (`@oppenheimer/shared/paging`, whose spec
 * holds its rules). What the console adds is how a walk that stopped short
 * says so: an `AppError` on the caller's definition, which a screen's
 * `ErrorAlert` draws in its own words. What breaks without it: a stop drawn
 * as a raw failure, or a bound reached drawn as nothing at all.
 */

const STOPPED_SHORT = { code: 'TEST_STOPPED_SHORT', message: 'Not everything could be loaded' };

describe('walkPages (console)', () => {
  it('says a later page failing as its own error, the failure as cause, keeping what it read', async () => {
    const failure = new Error('down');
    const readPage = vi
      .fn()
      .mockResolvedValueOnce({ items: ['a'], next: 'c1' })
      .mockRejectedValueOnce(failure);

    const walk = await walkPages({ readPage, maxPages: 5, stoppedShort: STOPPED_SHORT });

    expect(walk.items).toEqual(['a']);
    expect(walk.stoppedShort).toBeInstanceOf(AppError);
    expect(walk.stoppedShort).toMatchObject({ code: 'TEST_STOPPED_SHORT', cause: failure });
  });

  it('says reaching the bound as the same error, with no cause', async () => {
    const readPage = vi.fn().mockResolvedValueOnce({ items: ['a'], next: 'c1' });

    const walk = await walkPages({ readPage, maxPages: 1, stoppedShort: STOPPED_SHORT });

    expect(walk.stoppedShort).toMatchObject({ code: 'TEST_STOPPED_SHORT' });
    expect((walk.stoppedShort as Error).cause).toBeUndefined();
  });

  it('answers no error when the walk read the last page', async () => {
    const readPage = vi.fn().mockResolvedValueOnce({ items: ['a'], next: null });

    expect(await walkPages({ readPage, maxPages: 5, stoppedShort: STOPPED_SHORT })).toEqual({
      items: ['a'],
      stoppedShort: null,
    });
  });
});
