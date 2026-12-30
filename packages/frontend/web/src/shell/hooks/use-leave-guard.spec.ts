import { unsavedInput } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLeaveGuard } from './use-leave-guard';

let release: (() => void) | null = null;
afterEach(() => {
  release?.();
  release = null;
});

const way = () => ({ title: 'Leave this page?', confirmLabel: 'Leave page', run: vi.fn() });

describe('useLeaveGuard', () => {
  it('goes at once when nothing is unsaved', () => {
    const { result } = renderHook(() => useLeaveGuard());
    const next = way();

    act(() => result.current.leave(next));

    expect(next.run).toHaveBeenCalledOnce();
    expect(result.current.leaving).toBeNull();
  });

  // Regression: Add another account and Sign in again left the page at once
  // and threw away an editor's unsaved text; only a switch asked.
  it('waits for a confirm while an editor holds unsaved text, and goes nowhere on cancel', () => {
    release = unsavedInput.register(() => true);
    const { result } = renderHook(() => useLeaveGuard());
    const kept = way();
    const left = way();

    act(() => result.current.leave(kept));
    expect(kept.run).not.toHaveBeenCalled();
    act(() => result.current.cancel());
    expect(kept.run).not.toHaveBeenCalled();
    expect(result.current.leaving).toBeNull();

    act(() => result.current.leave(left));
    act(() => result.current.confirm());
    expect(left.run).toHaveBeenCalledOnce();
  });
});
