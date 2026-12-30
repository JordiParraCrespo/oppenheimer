import type { Analytics } from '@oppenheimer/frontend-consumer';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnalyticsModelsScreen } from '../screens/analytics-models/analytics-models';

/**
 * The Models page before and after its read answers: the same panels, in the
 * same order, side by side or across the page alike. What breaks this: the
 * placeholder went from the two charts straight to the table, so the table
 * jumped down by the whole cache hit panel when the figures landed.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

const totals = {
  attendedSeconds: 0,
  openSeconds: 0,
  tokens: 30,
  costUsd: 3,
  unpricedTokens: 0,
  fiveHourPercent: null,
  sevenDayPercent: null,
  toolCalls: 0,
};

const sessions = {
  tokens: 30,
  inputTokens: 20,
  outputTokens: 10,
  cacheReadTokens: 20,
  cacheWriteTokens: 0,
  costUsd: 3,
  unpricedTokens: 0,
  messages: 4,
  toolCalls: 0,
  tokensByDay: [10, 20],
  costByDay: [1, 2],
};

const answer: Analytics = {
  from: '2026-12-01',
  to: '2026-12-02',
  days: ['2026-12-01', '2026-12-02'],
  totals,
  bySource: { sessions, bots: null },
  botsLeftOut: false,
  openByDay: [0, 0],
  attendedByDay: [0, 0],
  tokensByDay: [10, 20],
  costByDay: [1, 2],
  messagesByHour: Array.from({ length: 24 }, () => 0),
  unpricedModels: [],
  models: [
    {
      model: 'claude-opus',
      inputTokens: 20,
      outputTokens: 10,
      cacheReadTokens: 20,
      cacheWriteTokens: 0,
      tokens: 30,
      tokensByDay: [10, 20],
      costByDay: [1, 2],
      cacheHitByDay: [0.5, null],
      messages: 4,
      sessions: 1,
      agents: ['claude'],
      bots: 0,
      costUsd: 3,
      sources: {
        sessions: { tokens: 30, costUsd: 3, messages: 4 },
        bots: { tokens: 0, costUsd: null, messages: 0 },
      },
    },
  ],
  tools: [],
  previous: null,
};

afterEach(cleanup);

/** Each panel in the order it is drawn: its title, and whether it shares a row or spans the page. */
const panels = (root: ParentNode) =>
  [...root.querySelectorAll('[data-slot="panel"]')].map((panel) => ({
    title: panel.querySelector('h2')?.textContent,
    span: panel.closest('[data-slot="panel-grid"]') ? 'paired' : 'full',
  }));

it('holds every panel’s place, in order and at its width, until the models land', async () => {
  let land = (_: Analytics) => {};
  const read = new Promise<Analytics>((resolve) => {
    land = resolve;
  });
  const kernel = {
    container: { get: () => ({ find: () => read }) },
  } as unknown as OppenheimerApp;
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <OppenheimerProvider app={kernel}>
        <AnalyticsModelsScreen />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  expect(container.querySelector('[aria-busy]')).not.toBeNull();
  const pending = panels(container);

  land(answer);
  await screen.findAllByText('claude-opus');
  expect(container.querySelector('[aria-busy]')).toBeNull();

  const loaded = panels(container);
  expect(loaded).toEqual([
    { title: 'analytics.ai.models.tokensTitle', span: 'paired' },
    { title: 'analytics.ai.models.costTitle', span: 'paired' },
    { title: 'analytics.ai.models.cacheTitle', span: 'full' },
    { title: 'analytics.ai.models.tableTitle', span: 'full' },
  ]);
  expect(pending).toEqual(loaded);
});
