import { describe, expect, it } from 'vitest';
import { analyticsWindow } from '../domain/pull-request-analytics.policy';
import {
  chartBarsOf,
  countedOnce,
  laneMixOf,
  periodFigureOf,
  viewerReviewedAt,
  waitingMixOf,
} from '../domain/pull-request-figures.policy';

/**
 * What each GitHub figure counts. How a snapshot becomes these facts is the
 * live analytics mapper's, in `pull-request.mapper.spec.ts`.
 */
const NOW = new Date('2026-10-06T12:00:00Z');

describe('the chart’s bars', () => {
  it('sum to the figure above them, leaving the first bar’s days before the period out', () => {
    const window = analyticsWindow('quarter', NOW);
    // The period opens on Wednesday 8 July at noon; its first bar is Monday the 6th.
    const pulls = [
      { createdAt: '2026-07-07T00:00:00Z', mergedAt: '2026-07-08T13:00:00Z' },
      { createdAt: '2026-07-09T00:00:00Z', mergedAt: null },
      { createdAt: '2026-10-05T00:00:00Z', mergedAt: null },
    ];
    const bars = chartBarsOf(pulls, window, 'week');
    expect(bars[0]).toEqual({ date: '2026-07-06', created: 1, merged: 1 });
    expect(bars.reduce((sum, bar) => sum + bar.created, 0)).toBe(
      periodFigureOf(
        pulls.map((pull) => pull.createdAt),
        window,
      ).value,
    );
  });
});

describe('the viewer’s reviews', () => {
  const reviews = [
    { login: 'ana', submittedAt: null },
    { login: 'bo', submittedAt: '2026-10-01T00:00:00Z' },
    { login: 'ana', submittedAt: '2026-10-02T00:00:00Z' },
    { login: 'ana', submittedAt: '2026-10-03T00:00:00Z' },
  ];

  it('dates the first one submitted, past a pending draft', () => {
    expect(viewerReviewedAt(reviews, 'ana')).toBe('2026-10-02T00:00:00Z');
  });

  it('has none for unread reviews or a viewer with no login', () => {
    expect(viewerReviewedAt(null, 'ana')).toBeNull();
    expect(viewerReviewedAt(reviews, null)).toBeNull();
  });
});

describe('the mixes', () => {
  it('lists every lane, and puts a pull request with unread files in none', () => {
    const mergedAt = '2026-10-05T00:00:00Z';
    expect(
      laneMixOf(
        [
          { lane: 'quick', mergedAt },
          { lane: null, mergedAt },
          { lane: 'deep', mergedAt: '2026-09-28T00:00:00Z' },
          { lane: 'deep', mergedAt: null },
        ],
        analyticsWindow('week', NOW),
      ),
    ).toEqual([
      { lane: 'deep', value: 0, previous: 1 },
      { lane: 'medium', value: 0, previous: 0 },
      { lane: 'quick', value: 1, previous: 0 },
    ]);
  });

  it('orders what holds pull requests by how many, a tie as first met, and skips what nothing holds', () => {
    const createdAt = '2026-10-06T06:00:00Z';
    expect(
      waitingMixOf(
        [
          { blocker: 'draft', createdAt },
          { blocker: null, createdAt },
          { blocker: 'behind', createdAt },
          { blocker: 'conflicts', createdAt },
          { blocker: 'conflicts', createdAt: '2026-10-06T10:00:00Z' },
        ],
        NOW,
      ),
    ).toEqual([
      { reason: 'conflicts', value: 2, medianHours: 4 },
      { reason: 'draft', value: 1, medianHours: 6 },
      { reason: 'behind', value: 1, medianHours: 6 },
    ]);
  });
});

describe('a pull request reached twice', () => {
  it('counts once, as the last read of it, in the place of the first', () => {
    const pulls = [
      { url: 'a', merged: false },
      { url: 'b', merged: false },
      { url: 'a', merged: true },
    ];
    expect(countedOnce(pulls, (pull) => pull.url)).toEqual([
      { url: 'a', merged: true },
      { url: 'b', merged: false },
    ]);
  });
});
