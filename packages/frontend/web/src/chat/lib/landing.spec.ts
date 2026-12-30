import { afterEach, expect, it } from 'vitest';
import { landingOf, readingLineOf } from './landing';

/**
 * Where a jump lands in a chat. What breaks this: a message taken under the
 * face that floats over a bot's chat, or a mark that names the message before
 * the one the jump landed on.
 */
afterEach(() => document.body.replaceChildren());

function chat(scrollPaddingTop: string): HTMLElement {
  const box = document.body.appendChild(document.createElement('div'));
  box.style.scrollPaddingTop = scrollPaddingTop;
  return box;
}

it('lands under what floats over the chat, and reads the message there as the one on screen', () => {
  const box = chat('130px');
  expect(landingOf(box)).toBe(130);
  expect(readingLineOf(box)).toBeGreaterThan(130);
});

it('keeps the first padding of a chat with nothing over it', () => {
  expect(landingOf(chat('auto'))).toBe(24);
  expect(landingOf(chat(''))).toBe(24);
});
