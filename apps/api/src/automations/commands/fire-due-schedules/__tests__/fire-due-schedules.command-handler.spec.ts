import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  automationRepositoryFake,
  automationSettingsRepositoryFake,
} from '../../../__tests__/automations-ports.spec-support';
import { AutomationLimitsResolver } from '../../../application/automation-limits.resolver';
import type {
  AutomationRepositoryPort,
  DueScheduleDecision,
  FiringContext,
  TriggerCandidate,
} from '../../../database/automation.repository.port';
import { AutomationEntity } from '../../../domain/automation.entity';
import type { WorkspaceLimits } from '../../../domain/automation-limits.policy';
import type { AutomationRunEntity } from '../../../domain/runs/automation-run.entity';
import { triggerFromInput } from '../../../domain/triggers/trigger-config.policy';
import { FireDueSchedulesCommand } from '../fire-due-schedules.command';
import { FireDueSchedulesCommandHandler } from '../fire-due-schedules.command-handler';

const now = new Date('2026-09-27T10:00:00Z');

function scheduled(name: string): TriggerCandidate {
  const automation = AutomationEntity.createNew({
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
  return { automation, trigger: automation.triggers[0] };
}

/**
 * The repository's side of the contract, in memory: every candidate is weighed
 * against the counts it read at the claim, and each run it queues is counted
 * before the next candidate is asked — which is what the real one does inside
 * its transaction.
 */
function fakeRepository(
  candidates: TriggerCandidate[],
  workspace: WorkspaceLimits,
  recent: FiringContext['recent'],
) {
  const decisions: DueScheduleDecision[] = [];
  const fireDueSchedules = vi.fn(
    async (
      _now: Date,
      _batch: number,
      _since: Date,
      decide: (c: TriggerCandidate, s: Date, x: FiringContext) => DueScheduleDecision,
    ): Promise<AutomationRunEntity[]> => {
      const counts = { ...recent };
      const queued: AutomationRunEntity[] = [];
      for (const candidate of candidates) {
        const decision = decide(candidate, now, { workspace, recent: { ...counts } });
        decisions.push(decision);
        if (decision.run?.isPending) {
          counts.automation += 1;
          counts.workspace += 1;
          queued.push(decision.run);
        }
      }
      return queued;
    },
  );
  return {
    repository: automationRepositoryFake({ fireDueSchedules }),
    fireDueSchedules,
    decisions,
  };
}

function handler(repository: AutomationRepositoryPort) {
  const settings = automationSettingsRepositoryFake({
    find: vi.fn(async () => {
      throw new Error('the tick reads its settings inside the claim, not through the store');
    }),
  });
  const config = new ConfigService({});
  return new FireDueSchedulesCommandHandler(
    repository,
    new AutomationLimitsResolver(settings, config),
  );
}

describe('FireDueSchedulesCommandHandler', () => {
  it('decides synchronously, from the context the claim read, with the rate window an hour back', async () => {
    const fake = fakeRepository([scheduled('One')], {}, { automation: 0, workspace: 0 });
    const queued = await handler(fake.repository).execute(new FireDueSchedulesCommand({ now }));
    expect(queued).toBe(1);
    const [, batch, since] = fake.fireDueSchedules.mock.calls[0];
    expect(batch).toBe(200);
    expect(since.toISOString()).toBe('2026-09-27T09:00:00.000Z');
    expect(fake.decisions[0].run?.isPending).toBe(true);
    expect(fake.decisions[0].nextFireAt).not.toBeNull();
  });

  it('fires while a workspace slot is left and skips once the cap is reached', async () => {
    const fake = fakeRepository(
      [scheduled('One'), scheduled('Two')],
      { maxRunsPerWorkspaceHour: 5 },
      { automation: 0, workspace: 4 },
    );
    const queued = await handler(fake.repository).execute(new FireDueSchedulesCommand({ now }));
    expect(queued).toBe(1);
    expect(fake.decisions[0].run?.outcome).toBe('pending');
    expect(fake.decisions[1].run?.outcome).toBe('skipped');
    expect(fake.decisions[1].run?.skipReason).toBe('workspace_rate_limited');
  });

  it("applies the workspace's saved per-automation cap from the context", async () => {
    const fake = fakeRepository(
      [scheduled('One')],
      { maxRunsPerAutomationHour: 2 },
      { automation: 2, workspace: 2 },
    );
    await handler(fake.repository).execute(new FireDueSchedulesCommand({ now }));
    expect(fake.decisions[0].run?.skipReason).toBe('automation_rate_limited');
  });
});
