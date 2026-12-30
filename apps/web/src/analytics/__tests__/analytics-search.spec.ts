import { describe, expect, it } from 'vitest';
import { analyticsSearchSchema, takesProject } from '../lib/analytics-search';

const PROJECT = '11111111-1111-4111-8111-111111111111';

// A hand-edited or truncated link must open Analytics on every project, not
// fail the route: a project the address cannot name is no project at all.
describe('the project in the address', () => {
  it('keeps a project id', () => {
    expect(analyticsSearchSchema.parse({ project: PROJECT }).project).toBe(PROJECT);
  });

  it('reads anything that is not an id as every project, keeping the range', () => {
    expect(analyticsSearchSchema.parse({ project: 'website', range: 'd30' })).toEqual({
      project: undefined,
      range: 'd30',
    });
    expect(analyticsSearchSchema.parse({ project: 42 }).project).toBeUndefined();
  });
});

// Bots belong to no project: their tab drawing the picker would offer a filter
// that changes nothing.
describe('takesProject', () => {
  it('is every tab but Bots', () => {
    expect(['work', 'sessions', 'ai', 'github'].every(takesProject)).toBe(true);
    expect(takesProject('bots')).toBe(false);
  });
});
