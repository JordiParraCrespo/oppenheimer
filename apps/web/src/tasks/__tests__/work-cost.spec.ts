import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { workCost } from '../screens/work-analytics/lib/work-cost';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

/** A row with no cost, or nothing completed, says so rather than $0 or a division by none. */
describe('workCost', () => {
  it('says there is no cost when none is known', () => {
    expect(workCost({ costUsd: null, costPerCompletedUsd: null }, 'en', t)).toBe(
      'analytics.work.table.noCost',
    );
  });

  it('adds the cost per completed task only where there is one', () => {
    expect(workCost({ costUsd: 12, costPerCompletedUsd: null }, 'en', t)).not.toContain('(');
    expect(workCost({ costUsd: 12, costPerCompletedUsd: 4 }, 'en', t)).toMatch(
      /12.* \(analytics\.work\.table\.perCompleted .*4/,
    );
  });
});
