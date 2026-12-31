import { activeAccountStore } from '@oppenheimer/frontend-core';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useActivityPanelShown } from '../screens/bot-chat/hooks/use-activity-panel';

/**
 * Whether a bot's panel shows. What breaks this: a phone that opens a bot on
 * its panel with the chat behind it, a panel opened or closed over the chat
 * there that changes what a wide window keeps, or a window made narrower, or
 * narrow again, that leaves the panel over the chat.
 */
// What is kept on the device is kept for the signed-in account.
activeAccountStore.setState({ accountId: 'account-1' });

let width: number;
let resized: () => void;
const resizeTo = (next: number) =>
  act(() => {
    width = next;
    resized();
  });

beforeEach(() => {
  width = 1440;
  localStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      const least = /min-width: ([\d.]+)rem/.exec(query)?.[1];
      return width >= Number(least) * 16;
    },
    addEventListener: (_: string, run: () => void) => {
      resized = run;
    },
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useActivityPanelShown', () => {
  it('shows the kept choice beside the chat, and keeps a new one', () => {
    const { result } = renderHook(() => useActivityPanelShown());
    expect(result.current.shown).toBe(true);
    act(() => result.current.setShown(false));
    expect(result.current.shown).toBe(false);
    expect(renderHook(() => useActivityPanelShown()).result.current.shown).toBe(false);
  });

  it.each([390, 1279])('opens a %ipx window on the chat, its panel once asked', (narrow) => {
    width = narrow;
    const { result } = renderHook(() => useActivityPanelShown());
    expect(result.current.shown).toBe(false);
    act(() => result.current.setShown(true));
    expect(result.current.shown).toBe(true);
    act(() => result.current.setShown(false));
    resizeTo(1440);
    expect(result.current.shown).toBe(true);
  });

  it('takes the panel off the chat as the window narrows', () => {
    const { result } = renderHook(() => useActivityPanelShown());
    resizeTo(1024);
    expect(result.current.shown).toBe(false);
  });

  it('forgets a panel asked for over the chat once there is room beside it', () => {
    width = 1024;
    const { result } = renderHook(() => useActivityPanelShown());
    act(() => result.current.setShown(true));
    resizeTo(1440);
    resizeTo(1024);
    expect(result.current.shown).toBe(false);
  });
});
