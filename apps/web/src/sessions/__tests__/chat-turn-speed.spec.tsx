import type { ChatTurn as Turn } from '@oppenheimer/frontend-consumer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatTurn } from '../session-chat/session-chat-turn/chat-turn';

/**
 * A turn's header shows how fast the model wrote only where its agent's line
 * times hold (Claude Code's): OpenCode stamps a line when its part started, so
 * the same counts would read many times too fast. What breaks this: the
 * figure drawn for every agent that sends output counts.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { rate?: number }) => (values?.rate ? `${values.rate} tok/s` : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

const turn: Turn = {
  id: 't1',
  prompt: null,
  steps: [{ kind: 'reply', id: 'r1', at: null, text: 'Done.' } as Turn['steps'][number]],
  model: 'claude-opus-5-5',
  contextTokens: null,
  startedAt: new Date('2026-10-21T09:00:00Z'),
  lastAt: new Date('2026-10-21T09:00:30Z'),
  output: { tokens: 1_000, ms: 20_000 },
  working: false,
};

it("shows a Claude Code turn's speed beside its clock", () => {
  render(<ChatTurn turn={turn} timed />);
  expect(screen.getByText(/50 tok\/s/)).toBeTruthy();
});

it("shows none where the agent's line times do not hold", () => {
  render(<ChatTurn turn={turn} />);
  expect(screen.queryByText(/tok\/s/)).toBeNull();
});
