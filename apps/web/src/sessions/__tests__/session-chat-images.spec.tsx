import { SessionChat as Chat, type SessionStream } from '@oppenheimer/frontend-consumer';
import type { ChatImageRef } from '@oppenheimer/shared/protocol';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { useChatImages } from '../session-chat/hooks/use-chat-images';
import { DrawnChatContext } from '../session-chat/hooks/use-drawn-chat';
import { SessionChat } from '../session-chat/session-chat';
import { connectChat } from '../session-terminal/lib/terminal-chat';

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  usePasteSessionFile: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}${JSON.stringify(args)}` : key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

/** What the browser's observer watches: `see` brings all of it into view. */
let watching: IntersectionObserverCallback[] = [];
const see = () =>
  act(() => {
    for (const callback of watching) {
      callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Element.prototype.scrollTo ??= () => {};
  watching = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe() {
        watching.push(this.callback);
      }
      disconnect() {
        watching = watching.filter((callback) => callback !== this.callback);
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const line = (type: string, uuid: string, content: unknown) =>
  JSON.stringify({ type, uuid, message: { role: type, content } });
const PASTED = { at: 0, index: 0 };
const SHOT = { at: 900, index: 0 };

/** A turn whose prompt has an image and whose one call read another, both only named by the host. */
function drawChat() {
  const chat = new Chat();
  const asked: ChatImageRef[] = [];
  chat.connect(() => {}, undefined, { askImage: (ref) => asked.push(ref) });
  chat.apply({
    reset: true,
    history: 'end',
    entries: [
      line('user', 'u', [
        { type: 'text', text: 'Like this' },
        { type: 'image', ref: PASTED },
      ]),
      line('assistant', 'a', [
        { type: 'tool_use', id: '1', name: 'Read', input: { file_path: '/tmp/shot.png' } },
      ]),
      line('user', 'r', [
        { type: 'tool_result', tool_use_id: '1', content: '[image]', images: [{ ref: SHOT }] },
      ]),
      line('assistant', 'b', [{ type: 'text', text: 'Looks right.' }]),
    ],
  });
  render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
  return { chat, asked };
}

it('asks for a pasted image once it is in view, and for a screenshot only once its step is opened', () => {
  // What breaks this: a chat that asks for every screenshot it holds, which
  // is what made scrolling up through one slow.
  const { chat, asked } = drawChat();
  expect(asked).toEqual([]);
  see();
  expect(asked).toEqual([PASTED]);
  act(() => chat.images.take({ ...PASTED, data: 'AAAA' }));
  const open = (name: string) =>
    screen.getByRole('button', { name: `common.chat.images.open{"name":"${name}"}` });
  expect(open('common.chat.images.pasted')).toBeTruthy();

  if (!screen.queryByRole('button', { name: /shot\.png/ })) {
    fireEvent.click(screen.getByRole('button', { name: /sessions\.chat\.turn\.worked/ }));
  }
  see();
  expect(asked).toEqual([PASTED]);
  fireEvent.click(screen.getByRole('button', { name: /shot\.png/ }));
  see();
  expect(asked).toEqual([PASTED, SHOT]);
  act(() => chat.images.take({ ...SHOT, data: 'BBBB' }));
  expect(open('shot.png').querySelector('img')?.getAttribute('src')).toBe(
    'data:image/jpeg;base64,BBBB',
  );
  // The host's own word for an image is not the call's output.
  expect(screen.queryByText('[image]')).toBeNull();
});

it('offers an image that never came again, and says so of one the host does not have', () => {
  const { chat, asked } = drawChat();
  see();
  act(() => vi.advanceTimersByTime(15_000));
  fireEvent.click(screen.getByRole('button', { name: /^common\.chat\.images\.retry/ }));
  expect(asked).toEqual([PASTED, PASTED]);
  act(() => chat.images.take(PASTED));
  expect(screen.getByText('common.chat.images.unavailable')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^common\.chat\.images\.retry/ })).toBeNull();
});

it('asks over the stream it is connected to, takes its answers, and lets go of it', () => {
  // What breaks this: a stream that says its console asks for images, over
  // which none is ever asked for or taken in.
  const chat = new Chat();
  const asked: ChatImageRef[] = [];
  const answers = new Set<Parameters<NonNullable<SessionStream['onChatImage']>>[0]>();
  const nothing = () => () => {};
  const stream: SessionStream = {
    onData: nothing,
    onEnd: nothing,
    onStatus: nothing,
    onChat: nothing,
    onChatImage: (listener) => {
      answers.add(listener);
      return () => answers.delete(listener);
    },
    askChatImage: (ref) => asked.push(ref),
    send: () => {},
    resize: () => {},
    reconnectNow: () => {},
    dispose: () => {},
  };
  const letGo = connectChat({ chat }, stream);
  chat.images.attached();
  chat.images.ask({ id: 'shot', ref: SHOT });
  expect(asked).toEqual([SHOT]);
  for (const answer of answers) answer({ ...SHOT, data: 'AAAA' });
  expect(chat.images.snapshot().get('shot')?.status).toBe('ready');
  letGo();
  expect(answers.size).toBe(0);
});

it('redraws a message for its own images alone', () => {
  // What breaks this: every message with pictures redrawn for each image that lands in the chat.
  const chat = new Chat();
  let drawn = 0;
  const own = [{ src: null, asked: { id: 'own', ref: PASTED } }];
  const { result } = renderHook(
    () => {
      drawn += 1;
      return useChatImages(own).tiles;
    },
    {
      wrapper: ({ children }) => <DrawnChatContext value={chat}>{children}</DrawnChatContext>,
    },
  );
  chat.images.connect(() => {});
  chat.images.attached();
  const before = drawn;
  act(() => chat.images.ask({ id: 'other', ref: SHOT }));
  act(() => chat.images.take({ ...SHOT, data: 'BBBB' }));
  expect(drawn).toBe(before);
  act(() => chat.images.ask({ id: 'own', ref: PASTED }));
  act(() => chat.images.take({ ...PASTED, data: 'AAAA' }));
  expect(result.current[0]?.src).toBe('data:image/jpeg;base64,AAAA');
});
