import { activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useUnattendedSessionsShown } from '../inbox.queries';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
const ACCOUNT = 'account-1';
activeAccountStore.setState({ accountId: ACCOUNT });

/**
 * A per-device switch (the Idle reminder) is one switch for the whole browser:
 * turned off in one tab, every other open tab follows, without a reload.
 * Before, each tab kept the value it first read. The switch keeps its value
 * for the module's life, so each case starts where the one before ended.
 */
describe('the per-device switches', () => {
  // The regression: a switch that is on by default read as off on a device
  // that never stored it, and as off again when another tab cleared storage.
  it('start on when on by default, and fall back to on when another tab clears it', () => {
    const { result } = renderHook(() => useUnattendedSessionsShown());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    act(() => {
      localStorage.removeItem(`${ACCOUNT}:oppenheimer.inbox.unattended`);
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: `${ACCOUNT}:oppenheimer.inbox.unattended`,
          newValue: null,
        }),
      );
    });
    expect(result.current[0]).toBe(true);
  });

  it('follow a change another tab wrote', () => {
    const { result } = renderHook(() => useUnattendedSessionsShown());
    expect(result.current[0]).toBe(true);

    act(() => {
      localStorage.setItem(`${ACCOUNT}:oppenheimer.inbox.unattended`, 'false');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: `${ACCOUNT}:oppenheimer.inbox.unattended`,
          newValue: 'false',
        }),
      );
    });
    expect(result.current[0]).toBe(false);
  });

  it('ignore another key changing', () => {
    const { result } = renderHook(() => useUnattendedSessionsShown());
    act(() => result.current[1](false));
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'something.else', newValue: 'true' }),
      );
    });
    expect(result.current[0]).toBe(false);
  });
});

describe('the per-device switches across accounts', () => {
  // Regression: a change another tab made to an account this tab had left was
  // ignored, so coming back to it showed the value held from before.
  it('show another tab’s change to an account this tab returns to', () => {
    const other = 'account-2';
    activeAccountStore.setState({ accountId: other });
    const { result, rerender } = renderHook(() => useUnattendedSessionsShown());
    act(() => result.current[1](true));
    activeAccountStore.setState({ accountId: ACCOUNT });
    rerender();

    act(() => {
      localStorage.setItem(`${other}:oppenheimer.inbox.unattended`, 'false');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: `${other}:oppenheimer.inbox.unattended`,
          newValue: 'false',
        }),
      );
    });
    activeAccountStore.setState({ accountId: other });
    rerender();

    expect(result.current[0]).toBe(false);
    activeAccountStore.setState({ accountId: ACCOUNT });
  });
});
