import type { PullRequestAnalytics } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { rangeLabel } from '../screens/pull-request-analytics/lib/analytics-view';

const period = (from: string, to: string) => ({ from, to }) as PullRequestAnalytics;

describe('the period line on the GitHub tab', () => {
  it('names today as one date, not as a range from a day to itself', () => {
    expect(rangeLabel(period('2026-12-05T12:00:00Z', '2026-12-05T12:30:00Z'), 'en')).toBe('Dec 5');
  });

  it('names a longer period by its first and last day', () => {
    expect(rangeLabel(period('2026-11-06T12:00:00Z', '2026-12-06T12:00:00Z'), 'en')).toBe(
      'Nov 6 – Dec 6',
    );
  });
});
