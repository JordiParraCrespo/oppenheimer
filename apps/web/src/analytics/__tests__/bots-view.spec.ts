import type { BotAnalytics } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { botsTabState } from '../screens/analytics-bots/lib/bots-view';

const read = (over: { bots?: number; totals?: Partial<BotAnalytics['totals']> } = {}) =>
  ({
    bots: over.bots ?? 1,
    totals: {
      turns: 0,
      tokens: 0,
      approvalsAsked: 0,
      questionsAsked: 0,
      goalsEnded: 0,
      automationRuns: 0,
      artifactsKept: 0,
      ...over.totals,
    },
  }) as BotAnalytics;

describe('which state the Bots tab draws', () => {
  it('says what bots are for when the workspace has none and nothing ran', () => {
    expect(botsTabState(read({ bots: 0 }))).toBe('noBots');
  });

  it('says the range was quiet, not that there are no bots, when bots exist', () => {
    expect(botsTabState(read())).toBe('empty');
  });

  it("draws the numbers once a session automation ran, even with no bot: they are the tab's too", () => {
    expect(botsTabState(read({ bots: 0, totals: { automationRuns: 2 } }))).toBe('measured');
  });

  it('draws the numbers for a bot whose only spend was outside its turns', () => {
    expect(botsTabState(read({ totals: { tokens: 120 } }))).toBe('measured');
  });
});
