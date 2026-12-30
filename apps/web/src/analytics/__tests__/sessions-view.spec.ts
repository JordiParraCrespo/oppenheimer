import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { agentLabelOf, formatWait, startsBars, waitingBars } from '../lib/sessions-view';

/**
 * How the Sessions tab writes an answer time and an agent. Regression: a
 * 40-second answer drawn as "0m", or an agent a newer API names breaking
 * the row instead of showing its id.
 */
describe('the Sessions tab’s words', () => {
  it('writes an answer under a minute in seconds, and longer ones in hours and minutes', () => {
    expect(formatWait(40, 'en')).toBe('40s');
    expect(formatWait(3900, 'en')).toBe('1h 05m');
  });

  it('names a known agent by its label and an unknown one by its id', () => {
    expect(agentLabelOf('claude-code')).toBe('Claude Code');
    expect(agentLabelOf('cursor')).toBe('Cursor');
    expect(agentLabelOf('someday-agent')).toBe('someday-agent');
  });
});

const daysFrom = (start: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
  );

const analytics = (days: string[]): SessionAnalytics => ({
  from: days[0] ?? '',
  to: days.at(-1) ?? '',
  timeZone: 'UTC',
  projectId: null,
  days,
  totals: {
    sessions: 0,
    started: 0,
    failedStarts: 0,
    restarts: 0,
    measuredSessions: 0,
    workingSeconds: null,
    blockedSeconds: null,
    idleSeconds: null,
    answers: 0,
    answerMedianSeconds: null,
    answerP75Seconds: null,
    sessionsPerTask: null,
    tasks: 0,
    pullsFollowed: 0,
  },
  workingByDay: days.map(() => 0),
  blockedByDay: days.map(() => 0),
  idleByDay: days.map(() => 0),
  slowestHour: null,
  agents: [],
  places: [],
  hosts: [],
  waitingByDay: days.map(() => ({ medianSeconds: 120, p75Seconds: 300, answers: 2 })),
  startsByDay: {
    person: days.map(() => 1),
    automation: days.map(() => 0),
    review: days.map(() => 0),
    bot: days.map(() => 0),
    failed: days.map(() => 1),
  },
});

describe('the Sessions tab’s Starts bars', () => {
  it('draws a bar a day over a fortnight', () => {
    const { weekly, bars } = startsBars(analytics(daysFrom('2026-11-08', 14)));
    expect(weekly).toBe(false);
    expect(bars).toHaveLength(14);
  });

  // Thirty groups of five bars are hairlines, with their dates on top of each other.
  it('sums a month into a bar a week, the failed starts with the rest', () => {
    const { weekly, bars } = startsBars(analytics(daysFrom('2026-11-08', 30)));
    expect(weekly).toBe(true);
    expect(bars.map((bar) => bar.start)).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
    ]);
    // Nov 8 is a Sunday: the first week holds one day, a whole week holds seven.
    expect(bars[0]?.values).toEqual({ person: 1, automation: 0, review: 0, bot: 0, failed: 1 });
    expect(bars[1]?.values.failed).toBe(7);
  });
});

// "Nov 8" beside "Nov 10" under a month of bars ran into one unreadable string.
describe('the Sessions tab’s Waiting on you bars', () => {
  it('keeps a bar a day, labelled by its day of the month with the month under the first', () => {
    const bars = waitingBars(analytics(daysFrom('2026-11-29', 30)), 'en');
    expect(bars).toHaveLength(30);
    expect(bars.slice(0, 3).map(({ label, sublabel }) => ({ label, sublabel }))).toEqual([
      { label: '29', sublabel: 'Nov' },
      { label: '30', sublabel: undefined },
      { label: '1', sublabel: 'Dec' },
    ]);
    expect(bars[0]?.readoutLabel).toBe('Nov 29');
    expect(bars[0]?.values).toEqual({ median: 2, p75: 5 });
  });
});
