import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDrawnTabs } from '../hooks/use-drawn-tabs';
import { useElapsed } from '../hooks/use-elapsed';
import { useNewSessionTab } from '../hooks/use-new-session-tab';
import { useTakeFiles } from '../hooks/use-take-files';
import { createFileHandOff } from '../lib/file-hand-off';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * The hooks that hold something open while a session's screen is up: the
 * clock of a start, the composer's end of a drop, the New session tab, and the
 * strip's count of what it drew.
 */

const lists = vi.hoisted(() => ({ answered: false, sessions: [] as { id: string }[] }));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSessions: ({ select }: { select: (list: { id: string }[]) => unknown }) =>
    lists.answered
      ? { data: select(lists.sessions), isPending: false, isSuccess: true }
      : { data: undefined, isPending: true, isSuccess: false },
  useBots: () => ({ data: new Set(), isPending: false, isSuccess: true }),
  useBotsStoppedShort: () => null,
}));

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

describe('useElapsed', () => {
  const ms = (value: number) => String(value);

  it('starts at the true time, moves every second, and stops when the start fails', () => {
    vi.useFakeTimers({ now: 10_000 });
    const since = new Date(10_000);
    // Another clock already running, half a second out of step with this one.
    renderHook(() => useElapsed(since, true, ms));
    vi.advanceTimersByTime(500);
    const clock = renderHook(({ ticking }) => useElapsed(since, ticking, ms), {
      initialProps: { ticking: true },
    });
    expect(clock.result.current).toBe('500');
    act(() => vi.advanceTimersByTime(2_000));
    expect(clock.result.current).toBe('2500');

    clock.rerender({ ticking: false });
    act(() => vi.advanceTimersByTime(5_000));
    expect(clock.result.current).toBe('2500');
  });

  it('leaves no timer behind', () => {
    vi.useFakeTimers();
    const clock = renderHook(() => useElapsed(new Date(), true, ms));
    expect(vi.getTimerCount()).toBe(1);
    clock.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useTakeFiles', () => {
  const files = [new File(['a'], 'a.txt')];

  it('hands files to the latest receiver, and to none once the composer is gone', () => {
    const handOff = createFileHandOff();
    const [first, second] = [vi.fn(), vi.fn()];
    const composer = renderHook(({ receive }) => useTakeFiles(handOff, receive), {
      initialProps: { receive: first },
    });
    composer.rerender({ receive: second });
    handOff.deliver(files);
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[files]]);

    composer.unmount();
    handOff.deliver(files);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('moves to the pane it is given, and takes nothing without one', () => {
    const [one, two] = [createFileHandOff(), createFileHandOff()];
    const receive = vi.fn();
    const composer = renderHook(({ from }) => useTakeFiles(from, receive), {
      initialProps: { from: one as typeof one | null },
    });
    composer.rerender({ from: two });
    one.deliver(files);
    expect(receive).not.toHaveBeenCalled();
    two.deliver(files);
    expect(receive).toHaveBeenCalledTimes(1);

    composer.rerender({ from: null });
    two.deliver(files);
    expect(receive).toHaveBeenCalledTimes(1);
  });
});

describe('useNewSessionTab', () => {
  it('keeps the tab after New session is left, until it is closed, and opens it on the way back', () => {
    const strip = renderHook(({ here }) => useNewSessionTab(here), {
      initialProps: { here: false },
    });
    expect(strip.result.current.open).toBe(false);
    strip.rerender({ here: true });
    expect(accountStorage.getItem('oppenheimer.sessions.tabs.new')).toBe('["open"]');
    strip.rerender({ here: false });
    expect(strip.result.current.open).toBe(true);
    act(() => strip.result.current.close());
    expect(strip.result.current.open).toBe(false);
    strip.rerender({ here: true });
    strip.rerender({ here: false });
    expect(strip.result.current.open).toBe(true);
  });
});

describe('useDrawnTabs', () => {
  it('remembers how many tabs it drew only once the lists answered', () => {
    const count = () => accountStorage.getItem('oppenheimer.sessions.tabs.drawn');
    accountStorage.setItem(
      'oppenheimer.sessions.tabs',
      JSON.stringify(['session:a', 'session:b', 'session:gone']),
    );
    lists.answered = false;
    const strip = renderHook(() => useDrawnTabs(null));
    // The placeholders of a loading list are not a count to keep.
    expect(strip.result.current.drawn).toHaveLength(3);
    expect(count()).toBeNull();

    lists.answered = true;
    lists.sessions = [{ id: 'a' }, { id: 'b' }];
    strip.rerender();
    expect(count()).toBe('2');
    lists.sessions = [];
    strip.rerender();
    expect(count()).toBe('0');
  });
});
