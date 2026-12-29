import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setStoredMark, useAllStoredMarks, useStoredMark } from './use-stored-mark';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * A mark on one row of a list the reader keeps on this device. What breaks
 * this: a snapshot of the whole list, which redraws every row of the sidebar
 * each time one is marked.
 */
const KEY = 'test.marks';

afterEach(() => window.localStorage.clear());

describe('stored marks', () => {
  it('redraws only the row whose mark changed', () => {
    const renders = { a: 0, b: 0 };
    const rowOf = (id: 'a' | 'b') =>
      renderHook(() => {
        renders[id] += 1;
        return useStoredMark(KEY, id);
      });
    const a = rowOf('a');
    const b = rowOf('b');

    act(() => setStoredMark(KEY, 'a', true));

    expect(a.result.current).toBe(true);
    expect(b.result.current).toBe(false);
    expect(renders).toEqual({ a: 2, b: 1 });
  });

  it('puts the latest mark first, and leaves a row already marked where it is', () => {
    setStoredMark(KEY, 'a', true);
    setStoredMark(KEY, 'b', true);
    setStoredMark(KEY, 'a', true);
    expect(accountStorage.getItem(KEY)).toBe(JSON.stringify(['b', 'a']));
  });

  it('says every row is marked only once each one is, and never for no rows', () => {
    const picked = renderHook(() => useAllStoredMarks(KEY, ['a', 'b']));
    act(() => setStoredMark(KEY, 'a', true));
    expect(picked.result.current).toBe(false);
    act(() => setStoredMark(KEY, 'b', true));
    expect(picked.result.current).toBe(true);

    expect(renderHook(() => useAllStoredMarks(KEY, [])).result.current).toBe(false);
  });
});
