import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFollowNext, useForgetVisitOnLeave } from '../hooks/use-inbox-visit';
import { inboxHeld } from '../lib/inbox-held';
import { inboxVisit } from '../lib/inbox-visit';
import { useInboxDeck } from '../screens/inbox/inbox-reader/hooks/use-inbox-deck';
import { useInboxHold } from '../screens/inbox/inbox-reader/inbox-item-message/inbox-unattended-card/hooks/use-inbox-hold';
import { unattendedItem } from './inbox-items.spec-support';

/**
 * What the deck keeps outside React lasts as long as what is on screen. What
 * breaks this: a hold that outlives its card or keeps an old copy of its item,
 * a visit remembered after the reader left (or forgotten by Strict Mode's
 * remount), or a card's exit timer that marks it done after the deck is gone.
 */

afterEach(() => {
  cleanup();
  inboxVisit.clear();
  vi.useRealTimers();
});

describe('holding the deck', () => {
  it('holds the item as last read, and lets go on closing and on leaving', () => {
    const first = unattendedItem();
    const refreshed = { ...first };
    const { rerender, unmount } = renderHook(({ item, on }) => useInboxHold(item, on), {
      initialProps: { item: first, on: false },
    });
    expect(inboxHeld.get()).toBeNull();
    rerender({ item: first, on: true });
    expect(inboxHeld.get()).toBe(first);
    rerender({ item: refreshed, on: true });
    expect(inboxHeld.get()).toBe(refreshed);
    rerender({ item: refreshed, on: false });
    expect(inboxHeld.get()).toBeNull();
    rerender({ item: refreshed, on: true });
    unmount();
    expect(inboxHeld.get()).toBeNull();
  });
});

describe('the visit', () => {
  it('follows what comes next, through Strict Mode, until the reader leaves', () => {
    const { rerender, unmount } = renderHook(
      ({ next }) => {
        useForgetVisitOnLeave();
        useFollowNext('a', next);
      },
      { initialProps: { next: 'b' as string | null }, wrapper: StrictMode },
    );
    expect(inboxVisit.get().following).toEqual({ a: 'b' });
    rerender({ next: null });
    expect(inboxVisit.get().following).toEqual({ a: null });
    unmount();
    expect(inboxVisit.get().following).toEqual({});
  });
});

describe('a card on its way out', () => {
  it('does its action once it has gone, and nothing when the deck left first', () => {
    vi.useFakeTimers();
    const then = vi.fn();
    const staying = renderHook(() => useInboxDeck('a'));
    act(() => staying.result.current.putAway('a', 'right', then));
    act(() => vi.advanceTimersByTime(1000));
    expect(then).toHaveBeenCalledTimes(1);

    const leaving = renderHook(() => useInboxDeck('b'));
    act(() => leaving.result.current.putAway('b', 'right', then));
    leaving.unmount();
    vi.advanceTimersByTime(1000);
    expect(then).toHaveBeenCalledTimes(1);
  });
});
