// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOncePer, useOnUnmount, useSubscription, useTimeout } from '../effects';

afterEach(cleanup);

describe('useOncePer', () => {
  it('runs once for a key, in StrictMode too, however often it renders', () => {
    const run = vi.fn();
    const { rerender } = renderHook(({ key }) => useOncePer(key, run), {
      initialProps: { key: 'a' },
      wrapper: StrictMode,
    });
    rerender({ key: 'a' });
    expect(run).toHaveBeenCalledTimes(1);
    rerender({ key: 'b' });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('waits on null, and runs the same key again after one', () => {
    const run = vi.fn();
    const { rerender } = renderHook(({ key }) => useOncePer(key, run), {
      initialProps: { key: null as string | null },
    });
    expect(run).not.toHaveBeenCalled();
    rerender({ key: 'a' });
    rerender({ key: null });
    rerender({ key: 'a' });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('calls what the render that brought the key passed', () => {
    const seen: string[] = [];
    const { rerender } = renderHook(({ key, say }) => useOncePer(key, () => seen.push(say)), {
      initialProps: { key: null as string | null, say: 'old' },
    });
    rerender({ key: 'a', say: 'new' });
    expect(seen).toEqual(['new']);
  });
});

describe('useSubscription', () => {
  it('stops the last key before it opens the next, and stops on leaving', () => {
    const log: string[] = [];
    const { rerender, unmount } = renderHook(
      ({ key }) =>
        useSubscription(key, () => {
          log.push(`open ${key}`);
          return () => log.push(`stop ${key}`);
        }),
      { initialProps: { key: 'a' as string | null } },
    );
    rerender({ key: 'a' });
    rerender({ key: 'b' });
    rerender({ key: null });
    rerender({ key: 'c' });
    unmount();
    expect(log).toEqual(['open a', 'stop a', 'open b', 'stop b', 'open c', 'stop c']);
  });
});

describe('useTimeout', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('runs the latest function after the wait, and not once the key has gone', () => {
    const seen: string[] = [];
    const { rerender } = renderHook(({ key, say }) => useTimeout(key, 100, () => seen.push(say)), {
      initialProps: { key: 'a' as string | null, say: 'one' },
    });
    act(() => void vi.advanceTimersByTime(60));
    rerender({ key: 'a', say: 'two' });
    act(() => void vi.advanceTimersByTime(60));
    expect(seen).toEqual(['two']);
    rerender({ key: 'b', say: 'three' });
    rerender({ key: null, say: 'three' });
    act(() => void vi.advanceTimersByTime(500));
    expect(seen).toEqual(['two']);
  });

  it('does not act on a new key when the last timer fires before it is cleared', () => {
    const seen: string[] = [];
    const { rerender } = renderHook(
      ({ key }) => {
        useTimeout(key, 100, () => seen.push(key));
        // The new key is drawn, and the last timer is not cleared yet.
        useLayoutEffect(() => {
          if (key === 'b') vi.advanceTimersByTime(100);
        }, [key]);
      },
      { initialProps: { key: 'a' } },
    );
    rerender({ key: 'b' });
    expect(seen).toEqual([]);
    act(() => void vi.advanceTimersByTime(100));
    expect(seen).toEqual(['b']);
  });
});

it('useOnUnmount runs the last function given, once, on leaving', () => {
  const seen: string[] = [];
  const { rerender, unmount } = renderHook(({ say }) => useOnUnmount(() => seen.push(say)), {
    initialProps: { say: 'one' },
  });
  rerender({ say: 'two' });
  expect(seen).toEqual([]);
  unmount();
  expect(seen).toEqual(['two']);
});
