import type { SessionId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  agentFunnelOf,
  analyticsWindow,
  barOf,
  bucketOf,
  ciSummaryOf,
  daysOf,
  type FirstReviewFacts,
  firstReviewHoursOf,
  median,
  percentile,
  periodOf,
  reviewHoursOf,
  reviewSessionSummaryOf,
  reviewWaitOf,
  timeToMergeOf,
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

  it('starts at local midnight a day whose clocks change after it, east of UTC', () => {
    // Auckland goes from UTC+12 to UTC+13 at 02:00 on Sep 27 2026: at UTC's midnight
    // the change is done, and at the local one, twelve hours before, it is not.
    const window = analyticsWindow('today', new Date('2026-09-27T03:00:00Z'), 'Pacific/Auckland');
    expect(window.from.toISOString()).toBe('2026-09-26T12:00:00.000Z');
    expect(daysOf(window)).toEqual(['2026-09-27']);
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
        { githubRepoId: 1, number: 7 },
        { githubRepoId: 1, number: 7 },
        { githubRepoId: 1, number: 8 },
        { githubRepoId: 1, number: 9 },
        { githubRepoId: 1, number: 10 },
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
  const at = (iso: string) => ({ sessionId: testId<SessionId>('s1'), occurredAt: new Date(iso) });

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
        { sessionId: testId('a'), startedAt: START },
        { sessionId: testId('b'), startedAt: START },
        { sessionId: testId('c'), startedAt: START },
        { sessionId: testId('open'), startedAt: START },
      ],
      [
        { sessionId: testId('a'), occurredAt: new Date('2026-12-04T11:00:00Z') },
        { sessionId: testId('b'), occurredAt: new Date('2026-12-04T12:00:00Z') },
        { sessionId: testId('c'), occurredAt: new Date('2026-12-04T15:00:00Z') },
        { sessionId: testId('c'), occurredAt: new Date('2026-12-04T19:00:00Z') },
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

describe('the wait for a first review', () => {
  const window = analyticsWindow('week', NOW);
  const pull = (overrides: Partial<FirstReviewFacts> = {}): FirstReviewFacts => ({
    createdAt: '2026-10-04T12:00:00Z',
    authorLogin: 'bo',
    headRef: 'tidy',
    reviews: [],
    ...overrides,
  });
  const review = (login: string, submittedAt: string | null) => ({ login, submittedAt });

  it('runs from opening to the earliest submitted review by someone other than the author', () => {
    expect(
      firstReviewHoursOf(
        pull({
          reviews: [
            review('bo', '2026-10-04T13:00:00Z'),
            review('ana', '2026-10-05T00:00:00Z'),
            review('cy', '2026-10-04T18:00:00Z'),
            review('dee', null),
          ],
        }),
      ),
    ).toBe(6);
  });

  // GitHub refusing the reviews is not nobody reviewing: neither a wait nor a zero.
  it('has no wait when the reviews were not read', () => {
    expect(firstReviewHoursOf(pull({ reviews: null }))).toBeNull();
  });

  it('has no wait when only the author, a pending draft, or nobody reviewed', () => {
    expect(firstReviewHoursOf(pull())).toBeNull();
    expect(
      firstReviewHoursOf(pull({ reviews: [review('bo', '2026-10-04T13:00:00Z')] })),
    ).toBeNull();
    expect(firstReviewHoursOf(pull({ reviews: [review('ana', null)] }))).toBeNull();
  });

  it('takes the shared moment when two first reviews were submitted at once', () => {
    expect(
      firstReviewHoursOf(
        pull({
          reviews: [review('ana', '2026-10-04T15:00:00Z'), review('cy', '2026-10-04T15:00:00Z')],
        }),
      ),
    ).toBe(3);
  });

  // No reviewer is told apart by kind: a bot account's review ends the wait as a person's does.
  it('counts a review from a bot account as a first review', () => {
    expect(
      firstReviewHoursOf(pull({ reviews: [review('review-bot[bot]', '2026-10-04T14:00:00Z')] })),
    ).toBe(2);
  });

  it('splits the medians by who opened the pull request: an agent’s branch or a person’s', () => {
    const pulls = [
      // People: 2h and 6h in this week, 10h the week before.
      pull({ reviews: [review('ana', '2026-10-04T14:00:00Z')] }),
      pull({ reviews: [review('ana', '2026-10-04T18:00:00Z')] }),
      pull({
        createdAt: '2026-09-28T00:00:00Z',
        reviews: [review('ana', '2026-09-28T10:00:00Z')],
      }),
      // Agents: 1h, 3h and 8h this week; an unread and an unreviewed one count in no median.
      pull({ headRef: 'oppenheimer/a', reviews: [review('ana', '2026-10-04T13:00:00Z')] }),
      pull({
        headRef: 'oppenheimer/b',
        reviews: [review('bo', '2026-10-04T13:00:00Z'), review('cy', '2026-10-04T15:00:00Z')],
      }),
      pull({ headRef: 'oppenheimer/c', reviews: [review('ana', '2026-10-04T20:00:00Z')] }),
      pull({ headRef: 'oppenheimer/d', reviews: null }),
      pull({ headRef: 'oppenheimer/e' }),
      // Opened outside both periods: in no median.
      pull({ createdAt: '2026-09-01T00:00:00Z', reviews: [review('ana', '2026-09-01T01:00:00Z')] }),
    ];

    expect(reviewWaitOf(pulls, window, 'people')).toEqual({ value: 4, previous: 10 });
    expect(reviewWaitOf(pulls, window, 'agents')).toEqual({ value: 3, previous: null });
    expect(reviewWaitOf(pulls, window, 'all')).toEqual({ value: 3, previous: 10 });
  });

  it('has no median over a period with no measured wait, rather than zero', () => {
    expect(reviewWaitOf([pull({ reviews: null })], window, 'all')).toEqual({
      value: null,
      previous: null,
    });
  });
});

describe('the time to merge', () => {
  const window = analyticsWindow('week', NOW);
  const pull = (createdAt: string, mergedAt: string | null) => ({ createdAt, mergedAt });

  it('is the median from opening to merge, placed in the period it merged in', () => {
    expect(
      timeToMergeOf(
        [
          // This week: 2h and 6h, the second opened in the week before.
          pull('2026-10-04T10:00:00Z', '2026-10-04T12:00:00Z'),
          pull('2026-09-29T06:00:00Z', '2026-09-29T12:00:00Z'),
          // The week before: 10h.
          pull('2026-09-28T00:00:00Z', '2026-09-28T10:00:00Z'),
          // Not merged, or merged before both periods: in neither median.
          pull('2026-10-04T00:00:00Z', null),
          pull('2026-09-01T00:00:00Z', '2026-09-01T05:00:00Z'),
        ],
        window,
      ),
    ).toEqual({ value: 4, previous: 10 });
  });

  it('has no median over a period with nothing merged, rather than zero', () => {
    expect(timeToMergeOf([pull('2026-10-04T00:00:00Z', null)], window)).toEqual({
      value: null,
      previous: null,
    });
  });
});
