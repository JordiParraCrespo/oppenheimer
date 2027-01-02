import type { SessionStream } from '@oppenheimer/frontend-consumer';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { mountSessionTerminal } from '../session-terminal/lib/terminal-runtime';

/**
 * A pane closed right after it opened, through a real xterm: it parses a
 * write on a later task and still calls back once disposed. The regression is
 * a callback that scrolls a terminal whose renderer is gone, which throws
 * where nothing catches it (OPPENHEIMER-WEB-A).
 */

const SILENT_STREAM = {
  onData: () => () => {},
  onEnd: () => () => {},
  onStatus: () => () => {},
  send: () => {},
  resize: () => {},
  reconnectNow: () => {},
  dispose: () => {},
} satisfies SessionStream;

const PICTURE = Array.from({ length: 200 }, (_, line) => `line ${line}`).join('\r\n');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  // xterm reads the pixel ratio through matchMedia, which jsdom lacks.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function openOnPicture() {
  const container = document.createElement('div');
  document.body.append(container);
  return mountSessionTerminal(container, SILENT_STREAM, { snapshot: PICTURE });
}

it('closes before its kept picture is parsed without touching the terminal again', () => {
  const unmount = openOnPicture();
  unmount();

  expect(() => vi.runAllTimers()).not.toThrow();
});

it('scrolls to the end of its kept picture while it is open', () => {
  const scrollToBottom = vi.spyOn(Terminal.prototype, 'scrollToBottom');
  const unmount = openOnPicture();
  expect(scrollToBottom).not.toHaveBeenCalled();

  vi.advanceTimersByTime(100);

  expect(scrollToBottom).toHaveBeenCalledOnce();
  unmount();
});
