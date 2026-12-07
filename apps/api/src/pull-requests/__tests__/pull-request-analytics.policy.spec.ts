import { describe, expect, it } from 'vitest';
import {
  agentFunnelOf,
  analyticsWindow,
  barOf,
  bucketOf,
  ciSummaryOf,
  daysOf,
  median,
  percentile,
  periodOf,
  reviewHoursOf,
  reviewSessionSummaryOf,
} from '../domain/pull-request-analytics.policy';

const NOW = new Date('2026-10-06T12:00:00.000Z');

describe('the analytics window', () => {
  it('places a moment in this period, the one before, or neither', () => {
    const window = analyticsWindow('week', NOW);
    expect(periodOf('2026-10-05T00:00:00.000Z', window)).toBe('current');
    expect(periodOf('2026-09-28T00:00:00.000Z', window)).toBe('previous');
    expect(periodOf('2026-09-01T00:00:00.000Z', window)).toBeNull();
    expect(periodOf(null, window)).toBeNull();
  });

  it('lists one day per day of the range, ending today', () => {
    const days = daysOf(analyticsWindow('week', NOW));
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toBe('2026-10-06');
  });

  it('reads today as the last day against the day before, not as an empty range', () => {
    const window = analyticsWindow('today', NOW);
    expect(daysOf(window)).toEqual(['2026-10-06']);
    expect(periodOf('2026-10-06T08:00:00.000Z', window)).toBe('current');
    expect(periodOf('2026-10-05T08:00:00.000Z', window)).toBe('previous');
  });

  it('reads today as the reader’s calendar day, not the UTC one', () => {
    // 18:00 on Dec 5 in Los Angeles is already Dec 6 in UTC.
    const window = analyticsWindow(
      'today',
      new Date('2026-12-06T02:00:00Z'),
      'America/Los_Angeles',
    );
    expect(window.from.toISOString()).toBe('2026-12-05T08:00:00.000Z');
    expect(window.previousFrom.toISOString()).toBe('2026-12-04T08:00:00.000Z');
    expect(daysOf(window)).toEqual(['2026-12-05']);
    // Merged at noon there: in the figure, and in the one bar.
    const merged = '2026-12-05T20:00:00Z';
    expect(periodOf(merged, window)).toBe('current');
    expect(barOf(merged, window, bucketOf('today'))).toBe('2026-12-05');
    // 23:30 the evening before is yesterday's.
    expect(periodOf('2026-12-05T07:30:00Z', window)).toBe('previous');
  });

  it('starts today at local midnight on the day after a DST change, against a 23-hour yesterday', () => {
    // Clocks went forward in Los Angeles on Mar 8 2026: PST before, PDT after.
    const window = analyticsWindow(
      'today',
      new Date('2026-03-09T17:00:00Z'),
      'America/Los_Angeles',
    );
    expect(window.from.toISOString()).toBe('2026-03-09T07:00:00.000Z');
    expect(window.previousFrom.toISOString()).toBe('2026-03-08T08:00:00.000Z');
    expect(daysOf(window)).toEqual(['2026-03-09']);
  });

  it('starts today at local midnight in a half-hour zone', () => {
    // 05:40 on Dec 6 in Kolkata, UTC+5:30.
    const window = analyticsWindow('today', new Date('2026-12-06T00:10:00Z'), 'Asia/Kolkata');
    expect(window.from.toISOString()).toBe('2026-12-05T18:30:00.000Z');
    expect(window.previousFrom.toISOString()).toBe('2026-12-04T18:30:00.000Z');
    expect(daysOf(window)).toEqual(['2026-12-06']);
  });

  it('starts a day whose midnight the clocks skip at its first instant, not the evening before', () => {
    // Santiago jumps from 00:00 to 01:00 on Sep 6 2026 (UTC-4 to UTC-3), so
    // the day begins at 01:00 local, 04:00Z. Midnight read naively is 03:00Z,
    // Sep 5 at 23:00 there: a pull request merged at 23:30 would count as today.
    const window = analyticsWindow('today', new Date('2026-09-06T16:00:00Z'), 'America/Santiago');
    expect(window.from.toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(periodOf('2026-09-06T03:30:00Z', window)).toBe('previous');
    expect(daysOf(window)).toEqual(['2026-09-06']);
  });
});

describe('the median', () => {
  it('is what one stuck pull request cannot move', () => {
    expect(median([])).toBeNull();
    expect(median([1, 2, 900])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('the p75', () => {
  // One rule for both figures: a p75 by another rule could sit below the median beside it.
  it('agrees with the median at a half and falls between the two nearest values', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(median([1, 2, 3, 4]));
    expect(percentile([1, 2, 3, 4, 5], 0.75)).toBe(4);
    expect(percentile([1, 2, 3, 4], 0.75)).toBe(3.25);
    expect(percentile([], 0.75)).toBeNull();
  });
});

describe('the CI diagnoses', () => {
  it('groups by check, most diagnosed first, and counts only what was called a flake as flaky', () => {
    const summary = ciSummaryOf([
      { check: 'unit', flake: 'real', relation: 'this_change', count: 2 },
      { check: 'e2e', flake: 'flake', relation: 'unrelated', count: 3 },
      { check: 'e2e', flake: 'unsure', relation: 'unclear', count: 1 },
      { check: 'unit', flake: 'flake', relation: 'unrelated', count: 1 },
      { check: 'lint', flake: 'real', relation: 'this_change', count: 1 },
    ]);

    expect(summary.checks).toEqual([
      { check: 'e2e', diagnosed: 4, flaky: 3 },
      { check: 'unit', diagnosed: 3, flaky: 1 },
      { check: 'lint', diagnosed: 1, flaky: 0 },
    ]);
    // An `unsure` verdict is not a flake: the share never reads above what was found.
    expect(summary.diagnosed).toBe(8);
    expect(summary.flaky).toBe(4);
    expect(summary.flakyShare).toBe(0.5);
    expect(summary.relations).toEqual([
      { relation: 'this_change', value: 3 },
      { relation: 'unrelated', value: 4 },
      { relation: 'unclear', value: 1 },
    ]);
  });

  it('has no flaky share over no diagnosis, rather than 0%', () => {
    const summary = ciSummaryOf([]);
    expect(summary.flakyShare).toBeNull();
    expect(summary.relations.every((row) => row.value === 0)).toBe(true);
  });
});

describe('the agent funnel', () => {
  it('counts a pull request two sessions followed once, and one not among the closed apart', () => {
    const funnel = agentFunnelOf(
      [
        { githubRepoId: '1', number: 7 },
        { githubRepoId: '1', number: 7 },
        { githubRepoId: '1', number: 8 },
        { githubRepoId: '1', number: 9 },
        { githubRepoId: '1', number: 10 },
      ],
      [
        { githubRepoId: 1, number: 7, merged: true },
        { githubRepoId: 1, number: 8, merged: true },
        { githubRepoId: 1, number: 9, merged: false },
      ],
    );

    expect(funnel).toEqual({
      followed: 4,
      merged: 2,
      closed: 1,
      notClosed: 1,
      mergedShare: 0.5,
    });
  });

  it('has no merged share when no session followed one, rather than 0%', () => {
    expect(agentFunnelOf([], []).mergedShare).toBeNull();
  });
});

describe('a review session’s time', () => {
  const START = new Date('2026-12-04T10:00:00Z');
  const at = (iso: string) => ({ sessionId: 's1', occurredAt: new Date(iso) });

  // `stoppedAt` is cleared by a restart; the log keeps the first stop, which is when the review ended.
  it('runs to the first stop, not to a later one after a restart', () => {
    expect(reviewHoursOf(START, [at('2026-12-04T13:00:00Z'), at('2026-12-05T10:00:00Z')])).toBe(3);
  });

  it('ends at a close when the session was closed without stopping first', () => {
    expect(reviewHoursOf(START, [at('2026-12-04T10:30:00Z')])).toBe(0.5);
  });

  it('has no time while still open, rather than one that grows with the clock', () => {
    expect(reviewHoursOf(START, [])).toBeNull();
  });

  it('counts an open review apart from the measured ones, never as a duration', () => {
    const { summary, hours } = reviewSessionSummaryOf(
      [
        { sessionId: 'a', startedAt: START },
        { sessionId: 'b', startedAt: START },
        { sessionId: 'c', startedAt: START },
        { sessionId: 'open', startedAt: START },
      ],
      [
        { sessionId: 'a', occurredAt: new Date('2026-12-04T11:00:00Z') },
        { sessionId: 'b', occurredAt: new Date('2026-12-04T12:00:00Z') },
        { sessionId: 'c', occurredAt: new Date('2026-12-04T15:00:00Z') },
        { sessionId: 'c', occurredAt: new Date('2026-12-04T19:00:00Z') },
      ],
    );

    expect(summary).toEqual({
      started: 4,
      finished: 3,
      open: 1,
      medianHours: 2,
      p75Hours: 3.5,
    });
    expect(hours.get('open')).toBeNull();
  });
});
