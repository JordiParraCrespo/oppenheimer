import { act, cleanup, render } from '@testing-library/react';
import { Component, type ReactNode, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOlderOnScrollUp } from '../bot-transcript/hooks/use-older-on-scroll-up';
import { ChatScroll } from '../hooks/use-sent-glide';

/**
 * A bot's older pages as the reader scrolls up. What breaks this: the page
 * drawn above the reader for a frame before their line is put back; their own
 * scrolling while the page is out undone when it lands; a page that drew
 * short leaving the chat stuck; a refused read asked again in a loop, or never
 * again once the reader comes back to the top.
 */

const load = vi.hoisted(() => ({
  loadOlder: vi.fn(),
  isPending: false,
  error: null as Error | null,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useLoadOlderBotMessages: () => ({ ...load }),
}));

/** The observers watching now, the newest last; each tells its hook whether the top is in view. */
let watching: { tell: (inView: boolean) => void }[] = [];
let scrollTop = 0;
/** How tall what is laid above the reader's line is. */
let above = 0;
/** Where the pane was scrolled as each commit was about to paint. */
let painted: number[] = [];

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly entry: { tell: (inView: boolean) => void };
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        this.entry = { tell: (inView) => callback([{ isIntersecting: inView }]) };
      }
      observe() {
        watching.push(this.entry);
      }
      disconnect() {
        watching = watching.filter((one) => one !== this.entry);
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  watching = [];
  scrollTop = 0;
  above = 0;
  painted = [];
  load.loadOlder.mockReset();
  load.isPending = false;
  load.error = null;
});

/** jsdom lays nothing out: `element` is 20px tall, at `top` from the window's. */
function place(element: HTMLElement, top: () => number) {
  element.getBoundingClientRect = () => ({ top: top(), bottom: top() + 20 }) as DOMRect;
}

function Transcript({ firstId, hasOlder = true }: { firstId: string; hasOlder?: boolean }) {
  const { top } = useOlderOnScrollUp('b1', hasOlder, firstId);
  return (
    <>
      {hasOlder ? <div ref={top} /> : null}
      <div>
        <p>the line being read</p>
      </div>
    </>
  );
}

/** Told of each commit after the transcript's own layout work, before the browser draws. */
class BeforePaint extends Component<{ children: ReactNode }> {
  override componentDidUpdate() {
    painted.push(scrollTop);
  }
  override render() {
    return this.props.children;
  }
}

function Chat({ children }: { children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const [pane] = useState({ scroller, room, hold: () => {} });
  return (
    <ChatScroll value={pane}>
      <div ref={scroller} data-testid="pane">
        <BeforePaint>{children}</BeforePaint>
      </div>
    </ChatScroll>
  );
}

/** The chat with `transcript` in it, the reader's line at the top of the pane. */
function open(transcript: ReactNode) {
  const view = render(<Chat>{transcript}</Chat>);
  const pane = view.getByTestId('pane');
  place(pane, () => 0);
  place(view.getByText('the line being read'), () => above - scrollTop);
  Object.defineProperty(pane, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
  return {
    pane,
    draw: (next: ReactNode) => view.rerender(<Chat>{next}</Chat>),
    close: () => view.unmount(),
  };
}

const reachTop = () => act(() => watching.at(-1)?.tell(true));
const leaveTop = () => act(() => watching.at(-1)?.tell(false));

describe('useOlderOnScrollUp', () => {
  it('has the reader back on their line before the page above it is drawn', () => {
    const chat = open(<Transcript firstId="m10" />);
    reachTop();
    expect(load.loadOlder).toHaveBeenCalledOnce();

    load.isPending = true;
    above = 30;
    chat.draw(<Transcript firstId="m10" />);
    expect(painted.at(-1)).toBe(30);

    load.isPending = false;
    above = 500;
    chat.draw(<Transcript firstId="m1" />);
    expect(painted.at(-1)).toBe(500);
  });

  it('keeps where the reader scrolled to while the page was out', () => {
    const chat = open(<Transcript firstId="m10" />);
    reachTop();
    load.isPending = true;
    chat.draw(<Transcript firstId="m10" />);

    scrollTop = -8;
    act(() => {
      chat.pane.dispatchEvent(new Event('scroll'));
    });
    load.isPending = false;
    above = 500;
    chat.draw(<Transcript firstId="m1" />);
    expect(scrollTop).toBe(492);
  });

  it('asks for one page at a time, and for the next when a page drew short', () => {
    const chat = open(<Transcript firstId="m10" />);
    reachTop();
    load.isPending = true;
    chat.draw(<Transcript firstId="m10" />);
    reachTop();
    expect(load.loadOlder).toHaveBeenCalledOnce();

    load.isPending = false;
    chat.draw(<Transcript firstId="m1" />);
    expect(watching).toHaveLength(1);
    reachTop();
    expect(load.loadOlder).toHaveBeenCalledTimes(2);
  });

  it('asks again after a refusal only once the reader comes back to the top', () => {
    const chat = open(<Transcript firstId="m10" />);
    reachTop();
    load.isPending = true;
    chat.draw(<Transcript firstId="m10" />);
    load.isPending = false;
    load.error = new Error('offline');
    chat.draw(<Transcript firstId="m10" />);

    reachTop();
    expect(load.loadOlder).toHaveBeenCalledOnce();
    leaveTop();
    reachTop();
    expect(load.loadOlder).toHaveBeenCalledTimes(2);

    // Refused so fast that no render saw it on its way: only the error is new.
    load.error = new Error('offline again');
    chat.draw(<Transcript firstId="m10" />);
    leaveTop();
    reachTop();
    expect(load.loadOlder).toHaveBeenCalledTimes(3);
  });

  it('stops watching at the first message and when the chat closes', () => {
    const chat = open(<Transcript firstId="m10" />);
    expect(watching).toHaveLength(1);
    chat.draw(<Transcript firstId="m1" hasOlder={false} />);
    expect(watching).toHaveLength(0);
    chat.draw(<Transcript firstId="m1" />);
    chat.close();
    expect(watching).toHaveLength(0);
  });
});
