import { cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReviewNextShortcut } from '../hooks/use-review-next-shortcut';

afterEach(cleanup);

it('handles n and Shift+N only while a next review is available', () => {
  const next = vi.fn();
  const { rerender } = renderHook(
    (enabled: boolean) => useReviewNextShortcut(enabled ? next : undefined),
    { initialProps: false },
  );
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(true);
  rerender(true);
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(false);
  expect(fireEvent.keyDown(document.body, { key: 'N', shiftKey: true })).toBe(false);
  rerender(false);
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(true);
  expect(next).toHaveBeenCalledTimes(2);
});
