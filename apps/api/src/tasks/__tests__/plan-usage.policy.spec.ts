import type { ProjectId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { measuredUsage, tokensMeasuredBy } from '../domain/plan-usage.policy';

const WEEK = {
  weekStart: '2026-12-07',
  projectId: testId<ProjectId>('a'),
  model: null,
  inputTokens: 1,
  outputTokens: 0,
  costUsd: '0.10',
};

describe('the usage a period is summed from', () => {
  // An empty list summed would answer 0 tokens and $0.00 as measured facts.
  it('is every week read, and none at all when no week was', () => {
    expect(measuredUsage([WEEK])).toEqual([WEEK]);
    expect(measuredUsage([])).toBeNull();
    expect(measuredUsage(null)).toBeNull();
  });
});

describe('what a period’s tokens were measured for', () => {
  it('is the headless agents when a week of usage was read, and none otherwise', () => {
    expect(tokensMeasuredBy([WEEK])).toBe('headless');
    expect(tokensMeasuredBy([])).toBe('none');
    expect(tokensMeasuredBy(null)).toBe('none');
  });
});
