import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOpenTabs } from '../hooks/use-open-tabs';
import {
  openTabOf,
  tabAfterClosing,
  tabAfterClosingMany,
  tabsToClose,
  withPlaceholdersCapped,
} from '../lib/open-tabs';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * The tabs over Sessions are this device's, kept across a reload, in the
 * order they were opened or dragged into. Arriving on a page opens its tab without moving
 * the others; closing the one on screen shows its neighbour, the way a
 * browser closes a tab; another browser tab's change is drawn here too.
 */

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('open tabs', () => {
  it('opens the page on screen at the end, keeps it across a reload, and never moves a tab already open', () => {
    const first = renderHook(({ shown }) => useOpenTabs(shown), {
      initialProps: { shown: 'session:a' },
    });
    first.rerender({ shown: 'bot:b' });
    first.rerender({ shown: 'session:a' });
    first.unmount();

    const reloaded = renderHook(() => useOpenTabs('session:a'));
    expect(reloaded.result.current.keys).toEqual(['session:a', 'bot:b']);
  });

  it('keeps the order the reader dragged the tabs into across a reload, a tab the strip did not draw in its place', () => {
    accountStorage.setItem(
      'oppenheimer.sessions.tabs',
      JSON.stringify(['session:a', 'session:gone', 'session:b', 'bot:c']),
    );
    const strip = renderHook(() => useOpenTabs('session:a'));
    // The strip drew three of them; the reader dragged the bot to the front.
    act(() => strip.result.current.reorder(['bot:c', 'session:a', 'session:b']));
    strip.unmount();

    const reloaded = renderHook(() => useOpenTabs('session:b'));
    // The one the strip left out stays after the tab it followed.
    expect(reloaded.result.current.keys).toEqual([
      'bot:c',
      'session:a',
      'session:gone',
      'session:b',
    ]);
  });

  it('keeps the page on screen where it was dropped, even before its tab was kept', () => {
    accountStorage.setItem('oppenheimer.sessions.tabs', JSON.stringify(['session:a', 'session:b']));
    const strip = renderHook(() => useOpenTabs('session:new'));
    // Another browser tab closed it, so the page on screen is drawn but not kept.
    act(() => strip.result.current.close(['session:new']));
    act(() => strip.result.current.reorder(['session:a', 'session:new', 'session:b']));
    expect(accountStorage.getItem('oppenheimer.sessions.tabs')).toBe(
      JSON.stringify(['session:a', 'session:new', 'session:b']),
    );
  });

  it('leaves closed a tab another browser tab closed while the drag was held', () => {
    accountStorage.setItem('oppenheimer.sessions.tabs', JSON.stringify(['session:a', 'session:b']));
    const strip = renderHook(() => useOpenTabs('session:a'));
    act(() => strip.result.current.close(['session:b']));
    // The drop names the tabs as they stood when it was picked up.
    act(() => strip.result.current.reorder(['session:b', 'session:a']));
    expect(strip.result.current.keys).toEqual(['session:a']);
  });

  it('shows the neighbour after the tab that closed, the one before at the end, and nothing after the last', () => {
    const keys = ['session:a', 'session:b', 'session:c'];
    expect(tabAfterClosing(keys, 'session:b', 'session:b')).toBe('session:c');
    expect(tabAfterClosing(keys, 'session:c', 'session:c')).toBe('session:b');
    expect(tabAfterClosing(['session:a'], 'session:a', 'session:a')).toBeNull();
    // Closing a tab that is not on screen leaves the screen as it is.
    expect(tabAfterClosing(keys, 'session:a', 'session:c')).toBe('session:a');
  });

  it("closes what a tab's menu names, counted from that tab, and nothing for a tab no longer drawn", () => {
    const keys = ['session:a', 'session:b', 'session:c', 'session:d'];
    expect(tabsToClose(keys, 'session:b', 'this')).toEqual(['session:b']);
    expect(tabsToClose(keys, 'session:b', 'others')).toEqual([
      'session:a',
      'session:c',
      'session:d',
    ]);
    expect(tabsToClose(keys, 'session:b', 'left')).toEqual(['session:a']);
    expect(tabsToClose(keys, 'session:b', 'right')).toEqual(['session:c', 'session:d']);
    expect(tabsToClose(keys, 'session:b', 'all')).toEqual(keys);
    expect(tabsToClose(keys, 'session:gone', 'all')).toEqual([]);
  });

  it("shows the menu's own tab when the page on screen closes with others, else the neighbour that stays", () => {
    const keys = ['session:a', 'session:b', 'session:c', 'session:d'];
    // The screen stays when it is not among those closed.
    expect(tabAfterClosingMany(keys, 'session:b', 'session:b', ['session:c', 'session:d'])).toBe(
      'session:b',
    );
    // Close others from b while d is on screen: b is lit, as in a browser.
    expect(
      tabAfterClosingMany(keys, 'session:d', 'session:b', ['session:a', 'session:c', 'session:d']),
    ).toBe('session:b');
    // Close b and c with c on screen: the neighbour that stays, d.
    expect(tabAfterClosingMany(keys, 'session:c', 'session:b', ['session:b', 'session:c'])).toBe(
      'session:d',
    );
    // Nothing left after it: the last one left before it.
    expect(
      tabAfterClosingMany(keys, 'session:d', 'session:c', ['session:b', 'session:c', 'session:d']),
    ).toBe('session:a');
    expect(tabAfterClosingMany(keys, 'session:a', 'session:a', keys)).toBeNull();
    expect(tabAfterClosingMany(keys, null, 'session:a', keys)).toBeNull();
  });

  it('keeps the page on screen among the tabs after it is closed, until the reader moves on', () => {
    const strip = renderHook(() => useOpenTabs('session:a'));
    act(() => strip.result.current.close(['session:a']));
    expect(strip.result.current.keys).toEqual(['session:a']);
  });

  it('redraws when another browser tab opens one, so both strips agree', () => {
    const strip = renderHook(() => useOpenTabs('session:a'));
    act(() => {
      accountStorage.setItem(
        'oppenheimer.sessions.tabs',
        JSON.stringify(['session:a', 'session:z']),
      );
      window.dispatchEvent(
        new StorageEvent('storage', { key: accountStorage.keyOf('oppenheimer.sessions.tabs') }),
      );
    });
    expect(strip.result.current.keys).toEqual(['session:a', 'session:z']);
  });

  it('draws no more placeholders while the lists load than the strip drew last time', () => {
    // Stored tabs can still name sessions deleted since; each would draw a placeholder.
    const tabs = [
      { key: 'session:a', placeholder: true },
      { key: 'session:shown', placeholder: false },
      { key: 'session:gone', placeholder: true },
      { key: 'session:gone-too', placeholder: true },
    ];
    const keys = (last: number | null) => withPlaceholdersCapped(tabs, last).map((one) => one.key);
    expect(keys(2)).toEqual(['session:a', 'session:shown']);
    expect(keys(1)).toEqual(['session:shown']);
    // A device that never drew the strip holds every stored tab's place.
    expect(keys(null)).toEqual(tabs.map((one) => one.key));
  });

  it('reads only what a tab can be: a session or a bot, with an id', () => {
    expect(openTabOf('session:a:b')).toEqual({ kind: 'session', id: 'a:b' });
    expect(openTabOf('bot:x')).toEqual({ kind: 'bot', id: 'x' });
    expect(openTabOf('task:x')).toBeNull();
    expect(openTabOf('session:')).toBeNull();
    expect(openTabOf('nonsense')).toBeNull();
  });

  // Last: the kit holds a refused list for the page, until a write lands.
  it('keeps the tabs on this page when storage refuses to save them', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const strip = renderHook(({ shown }) => useOpenTabs(shown), {
      initialProps: { shown: 'session:a' },
    });
    strip.rerender({ shown: 'session:b' });
    expect(strip.result.current.keys).toEqual(['session:a', 'session:b']);

    act(() => strip.result.current.close(['session:a']));
    expect(strip.result.current.keys).toEqual(['session:b']);
  });
});
