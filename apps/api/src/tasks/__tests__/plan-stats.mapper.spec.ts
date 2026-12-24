import { PlanStatsMapper, type PlanUsageWeek } from '../plan-stats.mapper';

const week = (weekStart: string, projectId: string, costUsd: string): PlanUsageWeek => ({
  weekStart,
  projectId,
  model: null,
  inputTokens: 1,
  outputTokens: 0,
  costUsd,
});

const toResponse = (usage: PlanUsageWeek[] | null) =>
  new PlanStatsMapper().toResponse({
    from: '2026-12-07',
    to: '2026-12-20',
    timeZone: 'UTC',
    weeks: ['2026-12-07', '2026-12-14'],
    counts: [],
    usage,
    previous: null,
  });

describe('PlanStatsMapper, costs', () => {
  // The second week, 0.815 + 0.19, is $1.005: a half cent. Regression: times
  // 100 as a float that is 100.49999999999999, and the week lost a cent.
  it('sums exactly, then rounds once to cents, a half up', () => {
    const { current, projects } = toResponse([
      week('2026-12-07', 'a', '1.1'),
      week('2026-12-07', 'b', '1.1'),
      week('2026-12-14', 'a', '0.815'),
      week('2026-12-14', 'b', '0.19'),
    ]);
    expect(current.costUsd).toBe(3.21);
    expect(current.costByWeek).toEqual([2.2, 1.01]);
    expect(projects.map((project) => project.costUsd)).toEqual([1.92, 1.29]);
  });

  it('answers null, not zero, when nothing was measured', () => {
    expect(toResponse([]).current).toMatchObject({ costUsd: null, costByWeek: null });
  });
});
