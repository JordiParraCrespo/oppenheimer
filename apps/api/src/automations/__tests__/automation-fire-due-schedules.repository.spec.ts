import type { OutboxService } from '@oppenheimer/backend-ddd';
import type { EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { dataSourceFake } from '../../__tests__/nest-fakes.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { entityManagerFake, ormRepositoryFake } from '../../__tests__/store-fakes.spec-support';
import { AutomationMapper } from '../database/automation.mapper';
import { AutomationOrmEntity } from '../database/automation.orm-entity';
import { AutomationRepository } from '../database/automation.repository';
import type { FiringContext } from '../database/automation.repository.port';
import { AutomationRevisionOrmEntity } from '../database/automation-revision.orm-entity';
import { AutomationRunMapper } from '../database/automation-run.mapper';
import { AutomationSettingsOrmEntity } from '../database/automation-settings.orm-entity';
import { AutomationTriggerMapper } from '../database/automation-trigger.mapper';
import { AutomationTriggerOrmEntity } from '../database/automation-trigger.orm-entity';
import { AutomationEntity } from '../domain/automation.entity';
import { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import { triggerFromInput } from '../domain/triggers/trigger-config.policy';

const now = new Date('2026-09-27T10:00:00Z');
const since = new Date('2026-09-27T09:00:00Z');

function scheduled(name: string) {
  return AutomationEntity.createNew({
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    ownerUserId: testId('user-1'),
    name,
    revision: {
      place: 'host',
      hostId: testId('host-1'),
      agent: 'claude-code',
      model: 'claude-sonnet-5',
      permission: 'auto',
      effort: null,
      prompt: 'Audit the manifests.',
      repositories: [{ installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' }],
      createdByUserId: testId('user-1'),
    },
    triggers: [
      triggerFromInput(
        { source: 'schedule', frequency: 'hourly', hour: 0, minute: 0, timezone: 'Europe/Madrid' },
        0,
      ),
    ],
    active: true,
    now,
  });
}

/**
 * The tick's one door is the outbox's transaction: the pool behind the data
 * source and the injected repository answers nothing, so a statement issued on
 * another connection while the tick holds its claim throws.
 */
function harness() {
  const automations = [scheduled('One'), scheduled('Two')];
  const mapper = new AutomationMapper();
  const stamps = { createdAt: now, updatedAt: now };
  const due = automations.map((automation) => ({
    ...AutomationTriggerMapper.toRecord(automation, automation.triggers[0]),
    ...stamps,
    nextFireAt: now,
  }));
  const statements: string[] = [];
  const locks: string[] = [];
  const builder = {
    where: () => builder,
    orderBy: () => builder,
    limit: () => builder,
    setLock: (mode: string) => {
      locks.push(mode);
      return builder;
    },
    setOnLocked: (mode: string) => {
      locks.push(mode);
      return builder;
    },
    getMany: async () => due,
  };
  const manager = entityManagerFake({
    getRepository: (entity: unknown) => {
      expect(entity).toBe(AutomationTriggerOrmEntity);
      return { createQueryBuilder: () => builder };
    },
    findBy: async (entity: unknown) => {
      statements.push(`findBy ${(entity as { name: string }).name}`);
      if (entity === AutomationOrmEntity) {
        return automations.map((automation) => ({ ...mapper.toRecord(automation), ...stamps }));
      }
      if (entity === AutomationRevisionOrmEntity) {
        return automations.map((automation) => ({
          ...mapper.revisionToRecord(automation),
          createdAt: now,
        }));
      }
      if (entity === AutomationTriggerOrmEntity) return due;
      if (entity === AutomationSettingsOrmEntity) {
        return [{ organizationId: 'org-1', maxRunsPerWorkspaceHour: 3, overlap: 'queue' }];
      }
      return [];
    },
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes('GROUPING SETS')) {
        return [
          { organizationId: 'org-1', automationId: null, count: '2' },
          { organizationId: 'org-1', automationId: automations[0].id, count: '2' },
        ];
      }
      if (sql.includes('INSERT INTO "automation_run"')) return [{ id: 'inserted' }];
      return [];
    },
  });
  const opened = vi.fn();
  const stageJob = vi.fn<OutboxService['stageJob']>(async () => undefined);
  const repository = new AutomationRepository(
    ormRepositoryFake(AutomationOrmEntity, {}),
    dataSourceFake(),
    outboxServiceFake({
      // Waking after commit is `OutboxService`'s own concern.
      transaction: <T>(work: (manager: EntityManager) => Promise<T>) => {
        opened();
        return work(manager);
      },
      stageJob,
      stageEvents: async () => undefined,
    }),
    mapper,
    new AutomationRunMapper(),
  );
  return { repository, automations, statements, locks, opened, stageJob };
}

describe('AutomationRepository.fireDueSchedules', () => {
  it('runs the whole tick on its transaction, and counts the runs it queues', async () => {
    const { repository, automations, statements, locks, opened, stageJob } = harness();
    const contexts: FiringContext[] = [];
    const queued = await repository.fireDueSchedules(
      now,
      200,
      since,
      ({ automation, trigger }, scheduledFor, context) => {
        contexts.push(structuredClone(context));
        const run = AutomationRunEntity.fire(
          {
            organizationId: automation.organizationId,
            automationId: automation.id,
            revisionId: automation.revision.id,
            triggerId: trigger.id,
            cause: 'schedule',
            causeKey: `schedule:${trigger.id}:${scheduledFor.toISOString()}`,
            causeSummary: { label: 'Schedule', text: 'Every hour', eventType: 'schedule' },
            inboundEventId: null,
            scheduledFor,
            requestedByUserId: null,
          },
          now,
        );
        return { run, nextFireAt: null };
      },
      'tick-1',
    );

    expect(locks).toEqual(['for_no_key_update', 'skip_locked']);
    expect(queued).toHaveLength(2);
    expect(statements.some((sql) => sql.includes('pg_advisory_xact_lock'))).toBe(true);
    expect(statements).toContain('findBy AutomationSettingsOrmEntity');
    // The saved settings, shaped once; the counts as read, then with the first run in them.
    expect(contexts[0]).toEqual({
      workspace: expect.objectContaining({ maxRunsPerWorkspaceHour: 3, overlap: 'queue' }),
      recent: { automation: 2, workspace: 2 },
    });
    expect(contexts[1].recent).toEqual({ automation: 0, workspace: 3 });
    expect(queued.map((run) => run.automationId)).toEqual(automations.map((a) => a.id));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(stageJob).toHaveBeenCalledTimes(2);
    // Each dispatch carries the tick's correlation id, passed in, not read ambiently.
    for (const [, job] of stageJob.mock.calls) expect(job.correlationId).toBe('tick-1');
  });

  it('takes the firing locks before it counts', async () => {
    const { repository, statements } = harness();
    await repository.fireDueSchedules(
      now,
      200,
      since,
      () => ({ run: null, nextFireAt: null }),
      'corr-1',
    );
    const lock = statements.findIndex((sql) => sql.includes('pg_advisory_xact_lock'));
    const count = statements.findIndex((sql) => sql.includes('GROUPING SETS'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(count);
  });
});
