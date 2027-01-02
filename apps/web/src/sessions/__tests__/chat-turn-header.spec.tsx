import { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatTurn } from '../session-chat/session-chat-turn/chat-turn';

/**
 * A settled turn's "Worked for" line says a real time, and opens only when the
 * turn folded something. What breaks this: "Worked for 0s" over a greeting, or
 * an arrow that shows nothing when it is pressed.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

const AT = '2026-12-24T16:40:03Z';
const WORKED = /sessions\.chat\.turn\.worked/;

const prompt = JSON.stringify({
  type: 'user',
  uuid: 'agy:0',
  timestamp: AT,
  message: { role: 'user', content: [{ type: 'text', text: 'hi' }] },
});
const answerAt = (timestamp: string, ...content: object[]) =>
  JSON.stringify({
    type: 'assistant',
    uuid: 'agy:1',
    timestamp,
    message: { role: 'assistant', model: 'gemini-4-neon-high', content },
  });
const answer = (...content: object[]) => answerAt(AT, ...content);
const words = { type: 'text', text: 'Hi! How can I help?' };

function drawn(entries: string[]) {
  const chat = new Chat();
  chat.apply({ reset: true, entries });
  const turn = chat.snapshot().turns.at(-1);
  if (!turn) throw new Error('no turn');
  return render(<ChatTurn turn={turn} />);
}

it('has no "Worked for" line on a turn that only answered in words, with no time to say', () => {
  const { container } = drawn([prompt, answer(words)]);
  expect(screen.getByText(words.text)).toBeTruthy();
  expect(screen.queryByText(WORKED)).toBeNull();
  expect(container.querySelector('[data-slot="message-trail"]')?.textContent).toContain(
    'Gemini 4 Neon',
  );
});

it('says how long a turn took with no arrow when it has nothing to open', () => {
  drawn([prompt, answerAt('2026-12-24T16:40:51Z', words)]);
  expect(screen.getByText(WORKED).textContent).toContain('48s');
  expect(screen.queryByRole('button', { name: WORKED })).toBeNull();
});

it('opens and closes the thinking a turn folded, with no time when its lines give none', () => {
  drawn([prompt, answer({ type: 'thinking', thinking: 'A greeting.' }, words)]);
  const line = screen.getByRole('button', { name: WORKED });
  expect(line.getAttribute('aria-expanded')).toBe('false');
  expect(line.textContent?.trim()).toBe('sessions.chat.turn.workedUntimed');
  const before = document.body.textContent;
  fireEvent.click(line);
  expect(line.getAttribute('aria-expanded')).toBe('true');
  expect(document.body.textContent).not.toBe(before);
  fireEvent.click(line);
  expect(document.body.textContent).toBe(before);
});

it('says a turn is working before it has anything to fold', () => {
  drawn([prompt]);
  expect(screen.getByText('sessions.chat.turn.working')).toBeTruthy();
  expect(screen.queryByRole('button', { expanded: true })).toBeNull();
});

it('has no line on a settled turn that left nothing to read', () => {
  const chat = new Chat();
  chat.apply({ reset: true, entries: [prompt, answerAt('2026-12-24T16:40:51Z', words)] });
  const turn = chat.snapshot().turns.at(-1);
  if (!turn) throw new Error('no turn');
  render(<ChatTurn turn={{ ...turn, steps: [] }} />);
  expect(screen.queryByText(WORKED)).toBeNull();
});
