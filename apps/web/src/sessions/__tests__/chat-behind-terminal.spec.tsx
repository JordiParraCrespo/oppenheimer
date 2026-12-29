import { useStickToBottom } from '@oppenheimer/design-system-web';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { Activity, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { useChatFindHighlights } from '../session-chat/hooks/use-chat-find-highlights';
import { useEarlierOnReach } from '../session-chat/hooks/use-earlier-on-reach';

/**
 * The chat is hidden behind the terminal, not unmounted, so its hooks stop
 * and start again with what they held. The regressions: earlier turns that
 * never load again, a find that moves the reader as the chat comes back, and
 * a message sent on the way out that the chat does not follow to.
 */

let mode: 'visible' | 'hidden';
const wrapper = ({ children }: { children: ReactNode }) => (
  <Activity mode={mode}>{children}</Activity>
);

beforeEach(() => {
  mode = 'visible';
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a chat hidden behind the terminal and shown again', () => {
  it('loads earlier turns when the reader left as they were asked for', () => {
    let reach = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(seen: (entries: { isIntersecting: boolean }[]) => void) {
          reach = () => seen([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const showEarlier = vi.fn();
    const { result, rerender } = renderHook(() => useEarlierOnReach(showEarlier), { wrapper });
    act(() => result.current(document.createElement('div')));
    act(() => reach());
    mode = 'hidden';
    rerender();
    act(() => vi.advanceTimersByTime(1_000));
    expect(showEarlier).not.toHaveBeenCalled();
    mode = 'visible';
    rerender();
    act(() => reach());
    act(() => vi.advanceTimersByTime(1_000));
    expect(showEarlier).toHaveBeenCalledOnce();
  });

  it('leaves the reader where they were while a find is open', () => {
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    const box = document.createElement('div');
    box.innerHTML = '<div data-turn="a"><p data-chat-find>a flaky test</p></div>';
    box.scrollBy = vi.fn();
    const scroller = { current: box };
    const hit = { turnId: 'a', index: 0 };
    const { rerender } = renderHook(() => useChatFindHighlights(scroller, 'flaky', hit as never), {
      wrapper,
    });
    expect(box.scrollBy).toHaveBeenCalledOnce();
    mode = 'hidden';
    rerender();
    mode = 'visible';
    rerender();
    expect(box.scrollBy).toHaveBeenCalledOnce();
  });

  it('is at the end when a message went while it was hidden', () => {
    let stick: ReturnType<typeof useStickToBottom> | undefined;
    function Chat() {
      stick = useStickToBottom();
      return (
        <div ref={stick.scroller} data-testid="scroller">
          <div ref={stick.content} />
        </div>
      );
    }
    const page = () => (
      <Activity mode={mode}>
        <Chat />
      </Activity>
    );
    const { getByTestId, rerender } = render(page());
    const box = getByTestId('scroller');
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 300 });
    act(() => stick?.jump(100));
    expect(box.scrollTop).toBe(100);
    mode = 'hidden';
    rerender(page());
    act(() => stick?.toLatest());
    mode = 'visible';
    rerender(page());
    expect(box.scrollTop).toBe(1000);
  });
});
