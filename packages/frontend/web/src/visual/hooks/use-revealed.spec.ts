import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useCountUp, useRevealed } from './use-revealed';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

/** Breaks if a figure stops short, skips the count, or goes on showing an old value. */
it('counts up in whole steps, starts again for a new target, then follows it at once', () => {
  const { result, rerender } = renderHook(({ target }) => useCountUp(target), {
    initialProps: { target: 100 },
  });
  expect(result.current).toBe(0);
  pass(350);
  expect(result.current).toBeGreaterThan(50);
  expect(result.current).toBeLessThan(100);
  expect(Number.isInteger(result.current)).toBe(true);

  rerender({ target: 1000 });
  pass(400);
  expect(result.current).toBeGreaterThan(500);
  expect(result.current).toBeLessThan(1000);
  pass(400);
  expect(result.current).toBe(1000);

  rerender({ target: 7 });
  expect(result.current).toBe(7);
});

/** Breaks if a bar is drawn whole at once: with no first frame at zero there is nothing to grow from. */
it('reveals a mark two frames after it is drawn, not in the first', () => {
  const { result } = renderHook(useRevealed);
  pass(17);
  expect(result.current).toBe(false);
  pass(17);
  expect(result.current).toBe(true);
});

it('gives a reader who asked for less motion the value at once', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(renderHook(() => useCountUp(100)).result.current).toBe(100);
  expect(renderHook(useRevealed).result.current).toBe(true);
});
