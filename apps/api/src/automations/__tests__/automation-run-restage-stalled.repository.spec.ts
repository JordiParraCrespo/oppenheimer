import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { dataSourceFake } from '../../__tests__/nest-fakes.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { entityManagerFake, ormRepositoryFake } from '../../__tests__/store-fakes.spec-support';
import { AutomationRunMapper } from '../automation-run.mapper';
import { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import { AutomationRunRepository } from '../database/automation-run.repository';

/**
 * TypeORM's `PostgresQueryRunner.query` answers `[rows, affected]` for `UPDATE` and
 * `DELETE` and the rows alone for everything else, and the sweep reads an
 * `UPDATE … RETURNING`. Read as rows, the sweep staged two jobs carrying
 * `runId: undefined` on every tick and never re-dispatched a run that was due. So the
 * harness answers in the driver's shape; a sweep written against the convenient one
 * fails here.
 */
function harness(rows: { id: string; automationId: string; cause: string }[]) {
  const staged: { queue: string; jobName: string; payload: Record<string, unknown> }[] = [];
  const manager = entityManagerFake({
    query: async (sql: string) => {
      if (!/^\s*UPDATE/i.test(sql)) throw new Error(`unexpected statement: ${sql}`);
      return [rows, rows.length];
    },
  });
  const outbox = outboxServiceFake({
    transaction: <T>(work: (manager: EntityManager) => Promise<T>) => work(manager),
    stageJob: async (
      _manager: EntityManager,
      params: { queue: string; jobName: string; payload: Record<string, unknown> },
    ) => {
      staged.push({ queue: params.queue, jobName: params.jobName, payload: params.payload });
    },
  });
  const repository = new AutomationRunRepository(
    ormRepositoryFake(AutomationRunOrmEntity, {}),
    dataSourceFake(),
    outbox,
    new AutomationRunMapper(),
  );
  return { repository, staged };
}

const due = [
  { id: 'run-1', automationId: 'automation-1', cause: 'schedule' },
  { id: 'run-2', automationId: 'automation-2', cause: 'event' },
];

describe('AutomationRunRepository.restageStalled', () => {
  it('stages one dispatch per run that was due, carrying its id', async () => {
    const { repository, staged } = harness(due);

    const restaged = await repository.restageStalled(new Date('2026-09-29T17:00:00Z'), 100);

    expect(restaged).toBe(2);
    expect(staged).toEqual([
      {
        queue: QUEUE_NAMES.AUTOMATION_RUNS,
        jobName: 'dispatch',
        payload: { runId: 'run-1' },
      },
      {
        queue: QUEUE_NAMES.AUTOMATION_RUNS,
        jobName: 'dispatch',
        payload: { runId: 'run-2' },
      },
    ]);
  });

  it('stages nothing when no run was due', async () => {
    const { repository, staged } = harness([]);

    expect(await repository.restageStalled(new Date('2026-09-29T17:00:00Z'), 100)).toBe(0);
    expect(staged).toEqual([]);
  });
});
