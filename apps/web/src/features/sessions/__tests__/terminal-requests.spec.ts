import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useSidePane } from '../hooks/use-side-pane';
import { requestTerminal, takeTerminalInput } from '../lib/terminal-requests';

/**
 * The Install of a missing agent's pane asks the side pane for a terminal and
 * that terminal to run the install. The regressions these hold: the command
 * running a second time when the pane is reopened or the link reconnects (a
 * second install over the first); a side pane already open staying on the tab
 * it showed, so Install seemed to do nothing; and an ask for one session
 * moving another session's pane.
 */
describe('terminal requests', () => {
  afterEach(() => {
    window.localStorage.clear();
    takeTerminalInput('s1', 1);
  });

  it('hands the command to its terminal once, with Enter', () => {
    requestTerminal('s1', 1, 'oppenheimer-runner agents install pi');
    expect(takeTerminalInput('s1', 2)).toBeUndefined();
    expect(takeTerminalInput('s1', 1)).toBe('oppenheimer-runner agents install pi\r');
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
