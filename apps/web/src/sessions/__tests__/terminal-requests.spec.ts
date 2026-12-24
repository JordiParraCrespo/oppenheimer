import { activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestTerminal, takeTerminalInput } from '../lib/terminal-requests';
import { useSidePane } from '../session-pane/session-side-pane/hooks/use-side-pane';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * The Install of a missing agent's pane asks the side pane for a terminal and
 * that terminal to run the install. The regressions these hold: the command
 * running a second time when the pane is reopened or the link reconnects (a
 * second install over the first); a side pane already open staying on the tab
 * it showed, so Install seemed to do nothing; and an ask for one session
 * moving another session's pane; a half-typed line in the shell running
 * into the command; and an ask no terminal took landing minutes later in a
 * new terminal that reused the index.
 */
describe('terminal requests', () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
    takeTerminalInput('s1', 1);
  });

  it('hands the command to its terminal once, on a cleared line, with Enter', () => {
    requestTerminal('s1', 1, 'oppenheimer-runner agents install pi');
    expect(takeTerminalInput('s1', 2)).toBeUndefined();
    expect(takeTerminalInput('s1', 1)).toBe('\x15oppenheimer-runner agents install pi\r');
    expect(takeTerminalInput('s1', 1)).toBeUndefined();
  });

  it('drops an ask no terminal took in time', () => {
    vi.useFakeTimers();
    requestTerminal('s1', 1, 'install-pi');
    vi.advanceTimersByTime(31_000);
    expect(takeTerminalInput('s1', 1)).toBeUndefined();
  });

  it('shows the terminal in an open side pane, and only in its own session', () => {
    const own = renderHook(() => useSidePane('s1'));
    const other = renderHook(() => useSidePane('s2'));
    act(() => requestTerminal('s1', 3));
    expect(own.result.current.kept.active).toBe('terminal:3');
    expect(other.result.current.kept.active).toBeNull();
  });

  it('opens a side pane that loads later on the terminal asked for', () => {
    requestTerminal('s1', 1);
    const pane = renderHook(() => useSidePane('s1'));
    expect(pane.result.current.kept.active).toBe('terminal:1');
  });
});
