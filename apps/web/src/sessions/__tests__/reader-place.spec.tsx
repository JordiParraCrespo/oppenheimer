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

/** Lays the chat out, which jsdom does not: every turn `TURN_PX` tall, one under another. */
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  Element.prototype.scrollTo ??= () => {};
  const drawn = () => [...document.querySelectorAll('[data-turn]')];
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(PANE_PX);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    () => drawn().length * TURN_PX,
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = drawn().indexOf(this);
    const scrolled = this.closest('.overflow-y-auto')?.scrollTop ?? 0;
    return at < 0
      ? new DOMRect(0, 0, 0, PANE_PX)
      : new DOMRect(0, at * TURN_PX - scrolled, 0, TURN_PX);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

it('brings a reader back to the turn they left the session on, and one at the end to the end', () => {
  const chat = chatOf(60);
  const first = open(chat);
  expect(first.box.scrollTop).toBe(40 * TURN_PX);
  first.unmount();

  const second = open(chat);
  expect(second.box.scrollTop).toBe(40 * TURN_PX);
  // Up to 100px into the sixth turn drawn, which is the 26th.
  fireEvent.wheel(second.box, { deltaY: -100 });
  act(() => {
    second.box.scrollTop = 5 * TURN_PX + 100;
    fireEvent.scroll(second.box);
  });
  const left = second.top()?.getAttribute('data-turn');
  second.unmount();

  // A turn arrives while they are away.
  chat.apply({
    entries: [
      JSON.stringify({ type: 'user', uuid: 'new', message: { role: 'user', content: 'New' } }),
    ],
  });
  const third = open(chat);
  expect(third.top()?.getAttribute('data-turn')).toBe(left);
  expect(third.top()?.getBoundingClientRect().top).toBe(-100);
  expect(screen.getByText('New')).toBeTruthy();
});
