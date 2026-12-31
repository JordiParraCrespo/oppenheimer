import type { ProjectId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import type { PlanEventWeeklyCount } from '../database/plan-event.repository.port';
import type { PlanUsageWeek } from '../domain/plan-usage.types';
import { PlanStatsResponseMapper } from '../dtos/plan-stats-response.mapper';

const week = (weekStart: string, projectId: ProjectId, costUsd: string): PlanUsageWeek => ({
  weekStart,
  projectId,
  model: null,
  inputTokens: 1,
  outputTokens: 0,
  costUsd,
});

const toResponse = (usage: PlanUsageWeek[] | null, counts: PlanEventWeeklyCount[] = []) =>
  new PlanStatsResponseMapper().toResponse({
    from: '2026-12-07',
    to: '2026-12-20',
    timeZone: 'UTC',
    weeks: ['2026-12-07', '2026-12-14'],
    counts,
    usage,
    previous: null,
  });

describe('PlanStatsResponseMapper, costs', () => {
  // The second week, 0.815 + 0.19, is $1.005: a half cent. Regression: times
  // 100 as a float that is 100.49999999999999, and the week lost a cent.
  it('sums exactly, then rounds once to cents, a half up', () => {
    const { current, projects } = toResponse([
      week('2026-12-07', testId('a'), '1.1'),
      week('2026-12-07', testId('b'), '1.1'),
      week('2026-12-14', testId('a'), '0.815'),
      week('2026-12-14', testId('b'), '0.19'),
    ]);
    expect(current.costUsd).toBe(3.21);
    expect(current.costByWeek).toEqual([2.2, 1.01]);
    expect(projects.map((project) => project.costUsd)).toEqual([1.92, 1.29]);
  });

  it('answers null, not zero, when nothing was measured', () => {
    expect(toResponse([]).current).toMatchObject({ costUsd: null, costByWeek: null });
  });
});

describe('PlanStatsResponseMapper, order', () => {
  // The rows come from a GROUP BY without an ORDER BY. Regression: the projects came out as
  // they were first met, so the same period could list them differently on each read.
  it('lists the projects by tasks completed, then by id, however the rows arrive', () => {
    const counts: PlanEventWeeklyCount[] = [
      { weekStart: '2026-12-07', projectId: testId('c'), kind: 'completed', count: 1 },
      { weekStart: '2026-12-07', projectId: testId('b'), kind: 'created', count: 9 },
      { weekStart: '2026-12-14', projectId: testId('d'), kind: 'completed', count: 4 },
      { weekStart: '2026-12-14', projectId: testId('a'), kind: 'created', count: 1 },
    ];
    const listed = (rows: PlanEventWeeklyCount[]) =>
      toResponse(null, rows).projects.map((project) => project.projectId);
    expect(listed(counts)).toEqual(['d', 'c', 'a', 'b']);
    expect(listed([...counts].reverse())).toEqual(['d', 'c', 'a', 'b']);
  });
});

describe('PlanStatsResponseMapper, what was measured', () => {
  // Said as measured with nothing read, the page draws zero tokens as a fact.
  it('says tokens were measured only when some week has them', () => {
    expect(toResponse([week('2026-12-07', testId('a'), '1')]).tokensMeasured).toBe('headless');
    expect(toResponse([]).tokensMeasured).toBe('none');
    expect(toResponse(null).tokensMeasured).toBe('none');
  });

  it('gives a project its tokens, and none rather than zero when nothing was measured', () => {
    const counts: PlanEventWeeklyCount[] = [
      { weekStart: '2026-12-07', projectId: testId('a'), kind: 'completed', count: 1 },
    ];
    const read = toResponse([week('2026-12-07', testId('a'), '1')], counts);
    expect([read.current.tokens, read.projects[0]?.tokens]).toEqual([1, 1]);
    for (const nothing of [[], null]) {
      const { current, projects } = toResponse(nothing, counts);
      expect(current).toMatchObject({ tokens: null, tokensByModel: null });
      expect(projects).toMatchObject([{ projectId: 'a', tokens: null, costUsd: null }]);
    }
  });
});
