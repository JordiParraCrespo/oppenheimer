import { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { TURNS_SHOWN } from '../session-chat/lib/drawn-window';
import { SessionChat } from '../session-chat/session-chat';

/**
 * The messages in the chat's margin: a mark for each one the person sent,
 * the ones above the drawn window among them, a card that says what a mark
 * stands for, and a press that takes the chat there.
 */
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  usePasteSessionFile: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  Element.prototype.scrollTo ??= () => {};
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const prompt = (at: number, content: unknown = `Question ${at}`) =>
  JSON.stringify({ type: 'user', uuid: `u${at}`, message: { role: 'user', content } });
const reply = (at: number, text = `Answer **${at}**`) =>
  JSON.stringify({
    type: 'assistant',
    uuid: `a${at}`,
    message: { role: 'assistant', content: [{ type: 'text', text }] },
  });
const talk = (count: number) =>
  Array.from({ length: count }, (_, at) => [prompt(at), reply(at)]).flat();

function open(entries: string[]) {
  const chat = new Chat();
  render(<SessionChat chat={chat} agent="claude-code" readOnly />);
  act(() => chat.apply({ reset: true, entries }));
  return chat;
}

const strip = () => screen.getByRole('navigation', { name: 'sessions.chat.navigator.label' });
const marks = () => within(strip()).getAllByRole('button');
const card = () => document.querySelector<HTMLElement>('[data-slot="chat-navigator-card"]');

describe('SessionChatNavigator', () => {
  it('has a mark for every message, drawn or not, and is on the newest at the end', () => {
    const count = TURNS_SHOWN + 5;
    open(talk(count));
    expect(screen.queryByText('Question 0')).toBeNull();
    expect(marks()).toHaveLength(count);
    expect(marks().at(-1)?.getAttribute('aria-current')).toBe('location');
  });

  it('stays away until there are two messages, and gains a mark as one lands', () => {
    const chat = open(talk(1));
    expect(screen.queryByRole('navigation')).toBeNull();
    act(() => chat.apply({ entries: [prompt(1)] }));
    expect(marks()).toHaveLength(2);
  });

  it('previews the message pointed at with the start of its answer, and closes on the way out', () => {
    open(talk(3));
    fireEvent.pointerEnter(marks()[1]);
    expect(card()?.textContent).toBe('Question 1Answer 1');
    fireEvent.pointerLeave(strip());
    expect(strip().querySelector('.w-7')).toBeNull();
  });

  it('says a message the agent has not answered is being worked on, and names it by its first line', () => {
    open([...talk(1), prompt(1, 'Look at this\nand that')]);
    fireEvent.pointerEnter(marks()[1]);
    expect(card()?.textContent).toBe('Look at thissessions.chat.navigator.working');
  });

  it('cuts a long answer without splitting an emoji', () => {
    open([...talk(1), prompt(1), reply(1, `${'a'.repeat(599)}😀 and more`)]);
    fireEvent.pointerEnter(marks()[1]);
    expect(card()?.textContent).toBe(`Question 1${'a'.repeat(599)}😀`);
  });

  it('reads a code block and a table as their words, without their marks', () => {
    open([
      ...talk(1),
      prompt(1),
      reply(1, '```ts\nconst a = 1;\n```'),
      prompt(2),
      reply(2, '| Item | Price |\n| --- | --- |\n| Cover | 70 |'),
    ]);
    fireEvent.pointerEnter(marks()[1]);
    expect(card()?.textContent).toMatch(/^Question 1\s*const a = 1;\s*$/);
    fireEvent.pointerEnter(marks()[2]);
    expect(card()?.textContent).toMatch(/^Question 2\s*Item\s+Price\s+Cover\s+70\s*$/);
  });

  it('draws a message above the window when its mark is pressed, and scrolls to it', () => {
    open(talk(TURNS_SHOWN + 5));
    const box = document.querySelector<HTMLElement>('.overflow-y-auto:has([data-slot])');
    if (!box) throw new Error('the chat has no scroller');
    Object.defineProperty(box, 'scrollHeight', { value: 9000 });
    Object.defineProperty(box, 'clientHeight', { value: 600 });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const top = this.getAttribute('data-turn') ? 1000 - box.scrollTop : 0;
      return DOMRect.fromRect({ y: top });
    });
    box.scrollTop = 8400;
    fireEvent.click(marks()[2]);
    expect(screen.getByText('Question 2')).toBeTruthy();
    // The turn's start, less the room left over it.
    expect(box.scrollTop).toBe(976);
  });

  it('is one tab stop the arrows move along', () => {
    open(talk(3));
    expect(marks().filter((mark) => mark.tabIndex === 0)).toEqual([marks()[2]]);
    marks()[2].focus();
    fireEvent.keyDown(marks()[2], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(marks()[1]);
    fireEvent.keyDown(marks()[1], { key: 'Home' });
    expect(document.activeElement).toBe(marks()[0]);
  });
});
