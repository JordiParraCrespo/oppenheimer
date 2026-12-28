import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickerReadOf, useSettledSearch } from '../picker-search';

/**
 * Every typed picker asks the API through this: once typing pauses, not once a
 * keystroke; an emptied field is the first page at once; and the last term
 * typed is the one asked, never one a slower timer left behind.
 */

const PAUSE = CORE_CONFIG.input.searchDebounceMs;

describe('useSettledSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('settles on the trimmed text once typing pauses, not before', () => {
    const { result } = renderHook(() => useSettledSearch());

    act(() => result.current.search('  web '));
    act(() => vi.advanceTimersByTime(PAUSE - 1));
    expect(result.current.term).toBe('');

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.term).toBe('web');
  });

  it('empties at once when the field is emptied, and drops a term still waiting', () => {
    const { result } = renderHook(() => useSettledSearch());
    act(() => result.current.search('web'));
    act(() => vi.advanceTimersByTime(PAUSE));
    expect(result.current.term).toBe('web');

    act(() => result.current.search('api'));
    act(() => result.current.search('   '));
    expect(result.current.term).toBe('');

    act(() => vi.advanceTimersByTime(PAUSE * 2));
    expect(result.current.term).toBe('');
  });

  it('asks the newest term, never one typed before it', () => {
    const { result } = renderHook(() => useSettledSearch());

    act(() => result.current.search('w'));
    act(() => vi.advanceTimersByTime(PAUSE - 1));
    act(() => result.current.search('wallet'));
    act(() => vi.advanceTimersByTime(PAUSE - 1));
    expect(result.current.term).toBe('');

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.term).toBe('wallet');
  });

  it('leaves no timer behind when the picker goes', () => {
    const { result, unmount } = renderHook(() => useSettledSearch());
    act(() => result.current.search('web'));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('pickerReadOf', () => {
  const settled = { term: 'web', search: () => undefined };

  it('counts what the page left out, and says a failed read failed rather than empty', () => {
    const retried = vi.fn();
    const read = pickerReadOf(settled, {
      data: { items: ['a', 'b'], total: 42 },
      isPending: false,
      isError: false,
      error: null,
      refetch: retried,
    });
    expect(read).toMatchObject({ query: 'web', items: ['a', 'b'], more: 40, failed: null });

    const down = new Error('down');
    const failed = pickerReadOf(settled, {
      data: undefined,
      isPending: false,
      isError: true,
      error: down,
      refetch: retried,
    });
    expect(failed).toMatchObject({ items: [], more: 0, failed: down });
    failed.retry();
    expect(retried).toHaveBeenCalledTimes(1);
  });
});
