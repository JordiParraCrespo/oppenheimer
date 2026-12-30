import type { ChatPendingPermission } from '@oppenheimer/frontend-consumer';
import { useOncePer, useSubscription } from '@oppenheimer/frontend-core/react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatFindHighlights } from '../session-chat/hooks/use-chat-find-highlights';
import { useEarlierOnReach } from '../session-chat/hooks/use-earlier-on-reach';
import { usePermissionAnswer } from '../session-chat/session-chat-send/hooks/use-permission-answer';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Nearing the top of a chat draws its earlier turns. The regressions: a page
 * asked for only at the very top, where the reader waits for it, an observer
 * left on a spinner that has gone, and one that runs an old render's answer.
 */
describe('useEarlierOnReach', () => {
  type Watch = {
    element: Element;
    options?: IntersectionObserverInit;
    on: boolean;
    reach: () => void;
  };
  const observers: Watch[] = [];
  beforeEach(() => {
    observers.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private mine: Watch | null = null;
        constructor(
          private readonly callback: (entries: { isIntersecting: boolean }[]) => void,
          private readonly options?: IntersectionObserverInit,
        ) {}
        observe(element: Element) {
          this.mine = {
            element,
            options: this.options,
            on: true,
            reach: () => this.callback([{ isIntersecting: true }]),
          };
          observers.push(this.mine);
        }
        disconnect() {
          if (this.mine) this.mine.on = false;
        }
      },
    );
  });
  const scroller = { current: document.createElement('div') };
  function Top({ at, show }: { at: number; show: () => void }) {
    return <p key={at} ref={useEarlierOnReach(show, scroller)} />;
  }
  const watching = () => observers.filter((observer) => observer.on);

  it('looks two panes ahead in the chat, at the spinner drawn now, and runs the latest', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender, container } = render(<Top at={1} show={first} />);
    expect(watching()[0].options).toEqual({
      root: scroller.current,
      rootMargin: '200% 0px 0px 0px',
    });
    rerender(<Top at={2} show={latest} />);
    expect(watching().map((observer) => observer.element)).toEqual([container.querySelector('p')]);
    act(() => watching()[0].reach());
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('looks only after the chat has scrolled itself to its end', () => {
    const seenAtScroll: number[] = [];
    function Chat() {
      const top = useEarlierOnReach(vi.fn(), scroller);
      // Where the chat's own hook puts its scroll at the end.
      useOncePer('drawn', () => void seenAtScroll.push(observers.length));
      return <p ref={top} />;
    }
    render(<Chat />);
    expect(seenAtScroll).toEqual([0]);
    expect(watching()).toHaveLength(1);
  });

  it('stops looking once the chat has closed', () => {
    const { unmount } = render(<Top at={1} show={vi.fn()} />);
    unmount();
    expect(watching()).toHaveLength(0);
  });
});

/**
 * An answered permission stays a moment after its dialog has gone. The
 * regression: the wait of one answer ending the next one early.
 */
describe('usePermissionAnswer', () => {
  const HOLD_MS = 1800;
  const pending = (id: string) =>
    ({ prompt: { id }, call: null }) as unknown as ChatPendingPermission;

  it('holds each answer for its own moment', () => {
    vi.useFakeTimers();
    const one = pending('one');
    const two = pending('two');
    const { result, rerender } = renderHook(
      ({ live }: { live: ChatPendingPermission | null }) => usePermissionAnswer(undefined, live),
      { initialProps: { live: one as ChatPendingPermission | null } },
    );
    act(() => result.current.took(one, 0));
    expect(result.current.picked).toBe(0);
    rerender({ live: null });
    act(() => vi.advanceTimersByTime(HOLD_MS - 100));
    rerender({ live: two });
    act(() => result.current.took(two, 1));
    rerender({ live: null });
    act(() => vi.advanceTimersByTime(HOLD_MS - 100));
    // The same dialog again, inside the moment: still the answer it was given.
    rerender({ live: two });
    expect(result.current.picked).toBe(1);
    rerender({ live: null });
    act(() => vi.advanceTimersByTime(HOLD_MS));
    rerender({ live: two });
    expect(result.current.picked).toBeNull();
  });

  it('starts the moment over when its dialog shows again', () => {
    vi.useFakeTimers();
    const one = pending('one');
    const { result, rerender } = renderHook(
      ({ live }: { live: ChatPendingPermission | null }) => usePermissionAnswer(undefined, live),
      { initialProps: { live: one as ChatPendingPermission | null } },
    );
    act(() => result.current.took(one, 0));
    rerender({ live: null });
    act(() => vi.advanceTimersByTime(HOLD_MS - 100));
    rerender({ live: one });
    rerender({ live: null });
    act(() => vi.advanceTimersByTime(HOLD_MS - 100));
    rerender({ live: one });
    expect(result.current.picked).toBe(0);
  });
});

/**
 * The find paints through one registry the whole page shares. The
 * regressions: a step whose cleanup wipes what the step after it painted, a
 * paint after the frame was drawn (the old match shows for a frame), and
 * matches left painted once the find closes.
 */
describe('useChatFindHighlights', () => {
  const registry = new Map<string, Range[]>();
  beforeEach(() => {
    registry.clear();
    // jsdom draws nothing, so it has no boxes for a range.
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    vi.stubGlobal('CSS', { highlights: registry });
    vi.stubGlobal('Highlight', class extends Array<Range> {});
  });
  type Find = { query: string | null; hit: { turnId: string; index: number } | null };
  function setup(initial: Find) {
    const box = document.createElement('div');
    box.innerHTML = '<div data-turn="t"><p data-chat-find>word word word</p></div>';
    const scrollBy = vi.fn();
    box.scrollBy = scrollBy;
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect());
    const scroller = { current: box };
    const beforePaint: number[] = [];
    let commits = 0;
    const hook = renderHook(
      ({ query, hit }: Find) => {
        useChatFindHighlights(scroller, query, hit);
        commits += 1;
        useSubscription(commits, () => void beforePaint.push(currentAt()), { beforePaint: true });
      },
      { initialProps: initial },
    );
    return { ...hook, scrollBy, beforePaint };
  }
  const currentAt = () => registry.get('chat-find-current')?.[0]?.startOffset ?? -1;

  it('leaves each step’s own match painted, before the frame is drawn', () => {
    const { rerender, scrollBy, beforePaint, unmount } = setup({
      query: 'word',
      hit: { turnId: 't', index: 0 },
    });
    expect(currentAt()).toBe(0);
    rerender({ query: 'word', hit: { turnId: 't', index: 1 } });
    expect(currentAt()).toBe(5);
    expect(beforePaint).toEqual([0, 5]);
    expect(registry.get('chat-find')).toHaveLength(2);
    expect(scrollBy).toHaveBeenCalledTimes(2);
    unmount();
    expect(registry.size).toBe(0);
  });

  it('scrolls again for the same place asked for again, and not for a render between', () => {
    const hit = { turnId: 't', index: 0 };
    const { rerender, scrollBy } = setup({ query: 'word', hit });
    rerender({ query: ' WORD ', hit });
    expect(scrollBy).toHaveBeenCalledTimes(1);
    rerender({ query: 'word', hit: { ...hit } });
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });

  it('clears the paint when the find closes', () => {
    const { rerender } = setup({ query: 'word', hit: null });
    expect(registry.get('chat-find')).toHaveLength(3);
    rerender({ query: null, hit: null });
    expect(registry.size).toBe(0);
  });
});
