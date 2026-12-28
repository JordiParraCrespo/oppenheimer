import type { LimitPace } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
  paceDetail,
  runsOutDetail,
  runsOutValue,
} from '../screens/analytics-limits/lib/pace-words';
import { resetsLine } from '../screens/analytics-limits/lib/window-resets';

/**
 * What the Limits page says of a week. What breaks this: a pace nobody could
 * measure read as one that lasts, or a week already used up asking for a
 * reading it does not need.
 */
const t = ((key: string) => key.replace('analytics.ai.', '')) as unknown as TFunction;
const at = (ms: number) => `at ${ms}`;
const words = { t, at, locale: 'en-US' };

const pace = (over: Partial<LimitPace>): LimitPace => ({
  hostId: 'h',
  agent: 'claude',
  status: 'notMeasured',
  gap: null,
  usedPercent: null,
  observedAt: null,
  windowStartsAt: null,
  resetsAt: null,
  perDay: null,
  projectedPercent: null,
  runsOutAt: null,
  ...over,
});

describe('the pace tiles', () => {
  it.each([
    ['no account', undefined, 'efficiency.notMeasured', 'limits.gap.noReading'],
    ['too early', pace({ gap: 'tooEarly' }), 'efficiency.notMeasured', 'limits.gap.tooEarly'],
    ['runs out', pace({ status: 'runsOut', runsOutAt: 5 }), 'at 5', 'limits.runsOutDetail'],
    ['lasts', pace({ status: 'doesNotRunOut' }), 'limits.notThisWeek', 'limits.doesNotRunOut'],
    ['ran out', pace({ status: 'ranOut', runsOutAt: 5 }), 'limits.ranOut', 'limits.ranOutAt'],
    ['ran out, not known when', pace({ status: 'ranOut' }), 'limits.ranOut', undefined],
  ])('says when a week runs out: %s', (_, row, value, detail) => {
    expect(runsOutValue(row, words)).toBe(value);
    expect(runsOutDetail(row, words)).toBe(detail);
  });

  it('says why a pace is missing, but not on a week already used up', () => {
    expect(paceDetail(pace({ gap: 'stale' }), words)).toBe('limits.gap.stale');
    expect(paceDetail(pace({ status: 'ranOut' }), words)).toBeUndefined();
    expect(paceDetail(pace({ status: 'ranOut', perDay: 20 }), words)).toBe('limits.paceDetail');
  });
});

describe('resetsLine', () => {
  it('names up to three resets, then only counts them', () => {
    const line = (resets: number[]) =>
      resetsLine(resets, {
        at,
        t: ((key: string, values?: { dates?: string }) =>
          values?.dates ?? key.replace('analytics.ai.limits.', '')) as unknown as TFunction,
      });
    expect(line([])).toBe('resetsNone');
    expect(line([1, 2, 3])).toBe('at 1, at 2, at 3');
    expect(line([1, 2, 3, 4])).toBe('resets');
  });
});
