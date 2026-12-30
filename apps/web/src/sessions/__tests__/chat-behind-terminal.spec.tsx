import { useStickToBottom } from '@oppenheimer/design-system-web';
import { SessionChat } from '@oppenheimer/frontend-consumer';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { Activity, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { useChatFindHighlights } from '../session-chat/hooks/use-chat-find-highlights';
import { useEarlierOnReach } from '../session-chat/hooks/use-earlier-on-reach';
import { useKeptPlace } from '../session-chat/hooks/use-kept-place';

/**
 * The chat is hidden behind the terminal, not unmounted, so its hooks stop
 * and start again with what they held. The regressions: earlier turns drawn
 * or asked for out of sight, or never again, a find that moves the reader as
 * the chat comes back, and a message sent on the way out that the chat does not follow to.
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
  it('looks for earlier turns only while it is shown', () => {
    let watching = 0;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {
          watching += 1;
        }
        disconnect() {
          watching -= 1;
        }
      },
    );
    const scroller = { current: document.createElement('div') };
    const { result, rerender } = renderHook(() => useEarlierOnReach(vi.fn(), scroller), {
      wrapper,
    });
    act(() => result.current(document.createElement('div')));
    expect(watching).toBe(1);
    mode = 'hidden';
    rerender();
    expect(watching).toBe(0);
    mode = 'visible';
    rerender();
    expect(watching).toBe(1);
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
    const chat = new SessionChat();
    // The turn on top is a place to come back to, for a chat opened again and not for one shown again.
    const onTop = (turn: HTMLElement | null) => {
      if (!turn) return;
      turn.getBoundingClientRect = () =>
        new DOMRect(0, 50 - screen.getByTestId('scroller').scrollTop, 0, 300);
    };
    function Chat() {
      stick = useStickToBottom();
      useKeptPlace({ chat, scroller: stick.scroller, atLatest: stick.atLatest, jump: stick.jump });
      return (
        <div ref={stick.scroller} data-testid="scroller">
          <div ref={stick.content}>
            <div ref={onTop} data-turn="a" />
          </div>
        </div>
      );
    }
    const page = () => (
      <Activity mode={mode}>
        <Chat />
      </Activity>
    );
    const { rerender } = render(page());
    const box = screen.getByTestId('scroller');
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
