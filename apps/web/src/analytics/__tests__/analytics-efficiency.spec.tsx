import type { AnalyticsSourceFigures } from '@oppenheimer/frontend-consumer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsEfficiency } from '../screens/analytics/analytics-efficiency';

/**
 * Overview's Efficiency card. What breaks this: a source that measured nothing
 * read as a rate of 0, a part no agent reported drawn as an empty bar, bots
 * that ran alone giving sessions a message of 0 tokens, or an empty card.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${Object.values(values).join(' ')}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

const figures = (over: Partial<AnalyticsSourceFigures> = {}): AnalyticsSourceFigures => ({
  tokens: 0,
  unpricedTokens: 0,
  tokensByDay: [],
  messages: 0,
  toolCalls: 0,
  costUsd: null,
  costByDay: [],
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});
const card = (sessions: AnalyticsSourceFigures, bots: AnalyticsSourceFigures | null) =>
  render(<AnalyticsEfficiency sessions={sessions} bots={bots} locale="en" />);
const parts = () => screen.queryAllByRole('listitem').map((row) => row.textContent);

const worked = figures({
  messages: 2,
  inputTokens: 200,
  cacheReadTokens: 600,
  outputTokens: 100,
});

describe('AnalyticsEfficiency', () => {
  it('shows an average message by its parts, without one nothing reported', () => {
    card(worked, null);
    expect(screen.getByText('450')).toBeTruthy();
    expect(parts()).toEqual([
      'analytics.ai.efficiency.part.cached300',
      'analytics.ai.efficiency.part.fresh100',
      'analytics.ai.efficiency.part.output50',
    ]);
  });

  it('splits the cache hit rate by source only once both measured one', () => {
    card(worked, figures({ inputTokens: 100, cacheReadTokens: 100 }));
    expect(screen.getByText(/analytics\.ai\.split .*75.*50/)).toBeTruthy();
    cleanup();
    card(worked, figures());
    expect(screen.queryByText(/analytics\.ai\.split/)).toBeNull();
    expect(screen.getByText('analytics.ai.percent 75')).toBeTruthy();
  });

  it('says a session message is not measured when only bots ran', () => {
    card(figures(), figures({ messages: 3, inputTokens: 100, cacheReadTokens: 100 }));
    expect(screen.getByText('analytics.ai.percent 50')).toBeTruthy();
    expect(screen.getByText('analytics.ai.efficiency.notMeasured')).toBeTruthy();
    expect(parts()).toEqual([]);
  });

  it('says nothing reported tokens instead of drawing an empty ring', () => {
    card(figures(), figures());
    expect(screen.getByText('analytics.ai.efficiency.none')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
