import { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { SessionChat } from '../session-chat/session-chat';

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  usePasteSessionFile: () => ({ mutateAsync: vi.fn() }),
}));

const TURN_PX = 300;
const PANE_PX = 500;
/** How tall each turn is, by its place among the ones drawn. */
let heightOf: (at: number) => number;
/** Brings the spinner at the top into view, which draws the turns above. */
let reachTop: () => void;

/** Lays the chat out, which jsdom does not: its turns one under another, scrolled no further than its end. */
beforeEach(() => {
  // A move up is the reader's only within a second of their wheel: on the real clock a
  // loaded machine can pass it between the two, and the chat goes back to its end.
  vi.useFakeTimers({ toFake: ['performance'] });
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  Element.prototype.scrollTo ??= () => {};
  const drawn = () => [...document.querySelectorAll('[data-turn]')];
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(PANE_PX);
  heightOf = () => TURN_PX;
  const topOf = (at: number) =>
    Array.from({ length: at }, (_, above) => heightOf(above)).reduce((sum, px) => sum + px, 0);
  const contentPx = () => topOf(drawn().length);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(contentPx);
  const scrolledTo = new WeakMap<Element, number>();
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    return scrolledTo.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, to) {
    scrolledTo.set(this, Math.max(0, Math.min(to, contentPx() - PANE_PX)));
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        reachTop = () =>
          act(() =>
            callback(
              [{ isIntersecting: true } as IntersectionObserverEntry],
              {} as IntersectionObserver,
            ),
          );
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = drawn().indexOf(this);
    const scrolled = this.closest('.overflow-y-auto')?.scrollTop ?? 0;
    return at < 0
      ? new DOMRect(0, 0, 0, PANE_PX)
      : new DOMRect(0, topOf(at) - scrolled, 0, heightOf(at));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function chatOf(turns: number) {
  const chat = new Chat();
  chat.apply({
    reset: true,
    history: 'end',
    entries: Array.from({ length: turns }, (_, n) =>
      JSON.stringify({
        type: 'user',
        uuid: `u${n}`,
        message: { role: 'user', content: `Prompt ${n}` },
      }),
    ),
  });
  return chat;
}

function open(chat: Chat) {
  const { container, unmount } = render(<SessionChat chat={chat} agent={null} readOnly />);
  const box = container.querySelector<HTMLElement>('.overflow-y-auto');
  if (!box) throw new Error('no scrolling column');
  // The browser reports the scroll the chat opens on; jsdom does not.
  fireEvent.scroll(box);
  const top = () =>
    [...box.querySelectorAll('[data-turn]')].find(
      (turn) => turn.getBoundingClientRect().bottom > 0,
    );
  return { box, unmount, top };
}

/** The end of the forty turns a chat opens on. */
const END = 40 * TURN_PX - PANE_PX;

function scrollUpTo(box: HTMLElement, top: number) {
  fireEvent.wheel(box, { deltaY: -100 });
  act(() => {
    box.scrollTop = top;
    fireEvent.scroll(box);
  });
}

const prompt = (uuid: string) =>
  JSON.stringify({ type: 'user', uuid, message: { role: 'user', content: 'New' } });

it('brings a reader back to the turn they left the session on, and one at the end to the end', () => {
  const chat = chatOf(60);
  const first = open(chat);
  expect(first.box.scrollTop).toBe(END);
  first.unmount();

  const second = open(chat);
  expect(second.box.scrollTop).toBe(END);
  // Up to 100px into the sixth turn drawn, which is the 26th.
  scrollUpTo(second.box, 5 * TURN_PX + 100);
  const left = second.top()?.getAttribute('data-turn');
  second.unmount();

  // A turn arrives while they are away.
  chat.apply({
    entries: [prompt('new')],
  });
  const third = open(chat);
  expect(third.top()?.getAttribute('data-turn')).toBe(left);
  expect(third.top()?.getBoundingClientRect().top).toBe(-100);
  expect(screen.getByText('New')).toBeTruthy();
});

it('brings a reader back to a turn above the ones a chat opens on', () => {
  const chat = chatOf(60);
  const first = open(chat);
  reachTop();
  scrollUpTo(first.box, 3 * TURN_PX);
  const left = first.top()?.getAttribute('data-turn');
  expect(first.top()?.textContent).toContain('Prompt 3');
  first.unmount();
  expect(open(chat).top()?.getAttribute('data-turn')).toBe(left);
});

it('keeps following the end for a reader who left at it', () => {
  // What breaks this: the turn on top as they left taken for the one they were reading.
  const chat = chatOf(60);
  open(chat).unmount();
  chat.apply({ entries: [prompt('n1'), prompt('n2'), prompt('n3')] });
  const { box } = open(chat);
  expect(box.scrollTop).toBe(END);
  expect(screen.getAllByText('New')).toHaveLength(3);
});

it('shows a turn that has folded since from its top', () => {
  const chat = chatOf(60);
  heightOf = (at) => (at === 5 ? 2000 : TURN_PX);
  const first = open(chat);
  scrollUpTo(first.box, 5 * TURN_PX + 1500);
  const left = first.top()?.getAttribute('data-turn');
  first.unmount();
  heightOf = () => TURN_PX;
  const { top } = open(chat);
  expect(top()?.getAttribute('data-turn')).toBe(left);
  expect(top()?.getBoundingClientRect().top).toBe(0);
});
