import { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatTurn } from '../session-chat/session-chat-turn/chat-turn';

/**
 * A session opened again the next day reads as its terminal does: the answered
 * turn is done, with its recap under it. What breaks this: the recap Claude
 * Code leaves for a person who was away not drawn, or the task its last
 * process left unfinished turning the answered turn back to working.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const line = (type: string, uuid: string, at: string, content: unknown, extra: object = {}) =>
  JSON.stringify({ type, uuid, timestamp: at, message: { role: type, content }, ...extra });

const answered = [
  line('user', 'u1', '2026-12-29T14:36:00.000Z', 'Have we pushed everything?'),
  line('assistant', 'a1', '2026-12-29T14:36:13.000Z', [{ type: 'text', text: 'Yes.' }]),
];
const recap = line(
  'system',
  's1',
  '2026-12-29T14:39:00.000Z',
  'All is in https://github.com/acme/app/pull/482. Next is a final test.',
  { subtype: 'away_summary' },
);
const unfinished = (summary: string) =>
  line(
    'user',
    'n1',
    '2026-12-30T10:31:00.000Z',
    `<task-notification><status>stopped</status>${summary}</task-notification>`,
  );

function drawn(entries: string[]) {
  const chat = new Chat();
  chat.apply({ reset: true, entries });
  const turn = chat.snapshot().turns.at(-1);
  if (!turn) throw new Error('no turn');
  return render(<ChatTurn turn={turn} />);
}

it('shows the recap under the answer, with its links open to follow', () => {
  drawn([...answered, recap]);
  expect(screen.getByText('sessions.chat.recap')).toBeTruthy();
  expect(screen.getByText(/Next is a final test/)).toBeTruthy();
  expect(screen.getByRole('link').getAttribute('href')).toBe(
    'https://github.com/acme/app/pull/482',
  );
});

it('says how long the answered turn worked, not that it still works', () => {
  drawn([...answered, recap, unfinished('')]);
  expect(screen.getByText('13s')).toBeTruthy();
  expect(screen.getByText('sessions.chat.turn.worked')).toBeTruthy();
  expect(screen.queryByText('sessions.chat.turn.working')).toBeNull();
});

it.each([
  ['its summary', '<summary>Dev server</summary>', 'Dev server'],
  ['that it was stopped, when it has none', '', 'sessions.chat.task.stopped'],
])('names the task that never finished by %s once the turn is opened', (_, summary, words) => {
  drawn([...answered, recap, unfinished(summary)]);
  for (const button of screen.getAllByRole('button', { expanded: false })) fireEvent.click(button);
  expect(screen.getByText(words)).toBeTruthy();
});

// Regression: a turn that ended yesterday said "2:36 PM" and read as today's.
it('names the day beside the model once midnight has passed, on a chat left open', () => {
  const ended = new Date(2026, 11, 29, 23, 0);
  vi.useFakeTimers({ now: new Date(2026, 11, 29, 23, 30) });
  const { container } = drawn([
    line('user', 'u1', ended.toISOString(), 'Go'),
    JSON.stringify({
      type: 'assistant',
      uuid: 'a1',
      timestamp: ended.toISOString(),
      message: {
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: 'Yes.' }],
      },
    }),
  ]);
  const trail = () => container.querySelector('[data-slot="message-trail"]')?.textContent;
  expect(trail()).toMatch(/^11:00\sPM · Opus 5\.5$/);
  act(() => {
    vi.advanceTimersByTime(60 * 60 * 1000);
  });
  expect(container.querySelector('[data-slot="chat-user-message-trail"]')?.textContent).toMatch(
    /Tuesday.*11:00\sPM/,
  );
  expect(trail()).toMatch(/^Tuesday.*11:00\sPM · Opus 5\.5$/);
});
