import { describe, expect, it } from 'vitest';
import { changedFields } from '../changed-fields';

/** What breaks this: an edit form sending back a field its person never touched. */
describe('changedFields', () => {
  it('names only the fields that differ, a cleared one included', () => {
    expect(
      changedFields<{ name: string; day: string | null; busy: boolean }>(
        { name: 'Wallet', day: '2026-12-24', busy: true },
        { name: 'Wallet', day: null, busy: true },
      ),
    ).toEqual({ day: null });
  });

  it('compares a list by what it holds, and sends it whole', () => {
    expect(changedFields({ days: [1, 2] }, { days: [1, 2] })).toEqual({});
    expect(changedFields({ days: [1, 2] }, { days: [2] })).toEqual({ days: [2] });
  });
});
