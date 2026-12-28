import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Component, type ReactNode, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { ChatScroll, useSentGlide } from '../hooks/use-sent-glide';

/**
 * A message you send glides to the top of the chat and the chat lands on it.
 * The regressions this guards: opening a chat gliding the newest message you
 * had already sent (it opens where it is), and the glide pulling back down a
 * reader who took hold of the scroll mid-way, the stored message that takes
 * the place of one drawn on send gliding it again, and a second send made
 * while the first is answering not gliding at all. Also: the scroll held only
 * once the browser drew the send, so the pane follows the growth first; and the
 * room sized from a drawn message that its stored one has replaced, and the
 * empty room still under the last line once the reader has scrolled past it, or
 * given back mid-answer, which pulls a reader who scrolled up back down.
 */

let held = false;
/** Whether the glide held the scroll as the last commit was about to paint. */
let heldAtPaint = false;
let resize: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.stubGlobal(
    'ResizeObserver',
    class extends ResizeObserverStub {
      constructor(callback: ResizeObserverCallback) {
        super(callback);
        resize = () => this.resize();
      }
      override disconnect() {
        resize = undefined;
      }
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function Transcript({ sent, answering }: { sent: string[]; answering: boolean }) {
  useSentGlide(sent.at(-1), answering);
  return sent.map((id) => <div key={id} data-message-id={id} />);
}

/** Told of each commit after the transcript's own layout work, before the browser draws. */
class BeforePaint extends Component<{ children: ReactNode }> {
  override componentDidUpdate() {
    heldAtPaint = held;
  }
  override render() {
    return this.props.children;
  }
}

function Harness({ sent, answering = false }: { sent: string[]; answering?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  return (
    <ChatScroll
      value={{
        scroller,
        room,
        hold: (owning) => {
          held = owning;
        },
      }}
    >
      <div ref={scroller} data-testid="scroller">
        <div>
          <BeforePaint>
            <Transcript sent={sent} answering={answering} />
          </BeforePaint>
        </div>
        <div ref={room} data-testid="room" />
      </div>
    </ChatScroll>
  );
}

/** A scroller, 1000px tall unless told, inside a 300px window, read where the reader left it. */
function measure(box: HTMLElement, height = () => 1000) {
  let top = 0;
  Object.defineProperty(box, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  Object.defineProperty(box, 'scrollHeight', { configurable: true, get: height });
  Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 300 });
}

describe('useSentGlide', () => {
  it('opens on the messages already sent and glides the next one you send', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    measure(box);
    box.scrollTop = 200;
    act(() => vi.advanceTimersByTime(400));
    expect(box.scrollTop).toBe(200);
    expect(held).toBe(false);

    view.rerender(<Harness sent={['m1', 'm2']} />);
    expect(held).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    expect(box.scrollTop).toBe(1000);
    expect(held).toBe(false);
  });

  it('lets go where the reader took hold of the scroll mid-glide', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    measure(box);

    view.rerender(<Harness sent={['m1', 'm2']} />);
    act(() => vi.advanceTimersByTime(50));
    box.scrollTop = 100;
    act(() => vi.advanceTimersByTime(400));
    expect(box.scrollTop).toBe(100);
    expect(held).toBe(false);
  });

  it('glides a send once, not again when its stored message takes its place', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    measure(box);

    view.rerender(<Harness sent={['m1', 'sending:a']} />);
    expect(held).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    box.scrollTop = 100;

    view.rerender(<Harness sent={['m1', 'm2']} />);
    expect(held).toBe(false);
    act(() => vi.advanceTimersByTime(400));
    expect(box.scrollTop).toBe(100);
  });

  it('finishes the glide when the stored message takes the place of the drawn one mid-way', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    measure(box);

    view.rerender(<Harness sent={['m1', 'sending:a']} />);
    act(() => vi.advanceTimersByTime(100));
    view.rerender(<Harness sent={['m1', 'm2']} />);
    expect(held).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    expect(box.scrollTop).toBe(1000);
    expect(held).toBe(false);
  });

  it('glides a second send made while the first is still answering', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    measure(box);

    view.rerender(<Harness sent={['m1', 'sending:a']} />);
    act(() => vi.advanceTimersByTime(400));
    view.rerender(<Harness sent={['m1', 'sending:a', 'sending:b']} />);
    expect(held).toBe(true);
  });

  it('holds the scroll before the send is drawn, and lets go when the chat closes mid-way', () => {
    const view = render(<Harness sent={['m1']} />);
    measure(view.getByTestId('scroller'));
    view.rerender(<Harness sent={['m1', 'm2']} />);
    expect(heldAtPaint).toBe(true);
    view.unmount();
    expect(held).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(resize).toBeUndefined();
  });

  it('sizes the room from the stored message once it takes the drawn one’s place', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    const room = view.getByTestId('room');
    measure(box);
    resize?.();
    expect(room.style.height).toBe('0px');

    view.rerender(<Harness sent={['m1', 'sending:a']} />);
    expect(room.style.height).toBe('300px');
    view.rerender(<Harness sent={['m1', 'm2']} />);
    resize?.();
    expect(room.style.height).toBe('300px');
  });

  it('gives the room back as the reader scrolls, once the glide and the answer are over', () => {
    const view = render(<Harness sent={['m1']} />);
    const box = view.getByTestId('scroller');
    const room = view.getByTestId('room');
    measure(box, () => 700 + (Number.parseFloat(room.style.height) || 0));
    const scrollTo = (top: number) => {
      box.scrollTop = top;
      fireEvent.scroll(box);
    };

    view.rerender(<Harness sent={['m1', 'm2']} />);
    fireEvent.scroll(box);
    act(() => vi.advanceTimersByTime(400));
    view.rerender(<Harness sent={['m1', 'm2']} answering />);
    scrollTo(600);
    expect(room.style.height).toBe('300px');
    view.rerender(<Harness sent={['m1', 'm2']} />);
    scrollTo(700);
    expect(room.style.height).toBe('300px');

    scrollTo(600);
    expect(room.style.height).toBe('200px');
    resize?.();
    expect(room.style.height).toBe('200px');

    scrollTo(300);
    expect(room.style.height).toBe('0px');
    scrollTo(400);
    resize?.();
    expect(room.style.height).toBe('0px');

    view.rerender(<Harness sent={['m1', 'm2', 'm3']} />);
    expect(room.style.height).toBe('300px');
  });
});
