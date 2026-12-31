import { describe, expect, it } from 'vitest';
import { tokensMeasuredBy } from '../domain/plan-usage.policy';

const WEEK = {
  weekStart: '2026-12-07',
  projectId: 'a',
  model: null,
  inputTokens: 1,
  outputTokens: 0,
  costUsd: '0.10',
};

describe('what a period’s tokens were measured for', () => {
  it('is the headless agents when a week of usage was read, and none otherwise', () => {
    expect(tokensMeasuredBy([WEEK])).toBe('headless');
    expect(tokensMeasuredBy([])).toBe('none');
    expect(tokensMeasuredBy(null)).toBe('none');
  });
});
