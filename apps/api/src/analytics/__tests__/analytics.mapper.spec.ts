import type { ProjectId, SessionId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { AnalyticsBreakdownRow } from '../domain/analytics-breakdown.policy';
import { AnalyticsResponseMapper } from '../dtos/analytics-response.mapper';

const row = (over: Partial<AnalyticsBreakdownRow>): AnalyticsBreakdownRow => ({
  id: testId<ProjectId>('p1'),
  projectId: testId('p1'),
  sessions: 1,
  attendedSeconds: 0,
  openSeconds: 0,
  tokens: 1,
  costUsd: '0',
  unpricedTokens: 0,
  fiveHourPercent: null,
  sevenDayPercent: null,
  toolCalls: 0,
  ...over,
});

const costs = (values: (string | null)[]) =>
  new AnalyticsResponseMapper()
    .toBreakdownResponse({
      group: 'projects',
      page: { rows: values.map((costUsd) => row({ costUsd })), total: 1, page: 1, limit: 25 },
      labels: [],
      taskTitles: new Map(),
    })
    .data.map((dto) => dto.costUsd);

describe('AnalyticsResponseMapper, what a row is called', () => {
  const namesOf = (group: 'sessions' | 'tasks' | 'projects') =>
    new AnalyticsResponseMapper()
      .toBreakdownResponse({
        group,
        page: {
          rows: [row({ id: testId<SessionId>('a') }), row({ id: testId<SessionId>('gone') })],
          total: 2,
          page: 1,
          limit: 25,
        },
        labels: [
          {
            sessionId: testId('a'),
            name: 'fix the build',
            projectId: testId('p1'),
            agent: 'claude-code',
          },
        ],
        taskTitles: new Map([['a', 'Ship it']]),
      })
      .data.map((dto) => dto.name);

  it('is its session’s name or its task’s title, empty for one that is gone, null for another group', () => {
    expect(namesOf('sessions')).toEqual(['fix the build', '']);
    expect(namesOf('tasks')).toEqual(['Ship it', '']);
    expect(namesOf('projects')).toEqual([null, null]);
  });
});

describe('AnalyticsResponseMapper, cents', () => {
  // The wire keeps a number of cents, or null for no price. Regression: 1.005
  // times 100 is 100.49999999999999, so a half cent went down.
  it('rounds a half cent up, and keeps no price apart from zero', () => {
    expect(costs(['1.005', '1.004999', '0.004', '0.000000001', '0', null])).toEqual([
      1.01,
      1,
      0,
      0,
      0,
      null,
    ]);
  });
});
