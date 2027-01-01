import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import {
  type AutomationId,
  createAutomationSchema,
  FIELD_BOUNDS,
  listAutomationRunsQuerySchema,
  type OrganizationId,
  runHistoryQuerySchema,
  type UserId,
} from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { repositoryAccessFake } from '../../github/__tests__/github-ports.spec-support';
import { hostAccessFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { projectLookupFake } from '../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../projects/domain/project.entity';
import { AutomationPlanFactory } from '../application/automation-plan.factory';
import { HostUnpairedPausesAutomationsDomainEventHandler } from '../application/event-handlers/host-unpaired.domain-event-handler';
import { BotRoutineResolver } from '../application/routines/bot-routine.resolver';
import { CreateAutomationCommand } from '../commands/create-automation/create-automation.command';
import { CreateAutomationCommandHandler } from '../commands/create-automation/create-automation.command-handler';
import { DeleteBotRoutineCommand } from '../commands/delete-bot-routine/delete-bot-routine.command';
import { DeleteBotRoutineCommandHandler } from '../commands/delete-bot-routine/delete-bot-routine.command-handler';
import { DuplicateAutomationCommand } from '../commands/duplicate-automation/duplicate-automation.command';
import { DuplicateAutomationCommandHandler } from '../commands/duplicate-automation/duplicate-automation.command-handler';
import { PauseAutomationCommand } from '../commands/pause-automation/pause-automation.command';
import { PauseAutomationCommandHandler } from '../commands/pause-automation/pause-automation.command-handler';
import { RestageStalledRunsCommand } from '../commands/restage-stalled-runs/restage-stalled-runs.command';
import { RestageStalledRunsCommandHandler } from '../commands/restage-stalled-runs/restage-stalled-runs.command-handler';
import { RunAutomationCommand } from '../commands/run-automation/run-automation.command';
import { RunAutomationCommandHandler } from '../commands/run-automation/run-automation.command-handler';
import { RunBotRoutineCommand } from '../commands/run-bot-routine/run-bot-routine.command';
import { RunBotRoutineCommandHandler } from '../commands/run-bot-routine/run-bot-routine.command-handler';
import { UpdateAutomationCommand } from '../commands/update-automation/update-automation.command';
import { UpdateAutomationCommandHandler } from '../commands/update-automation/update-automation.command-handler';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationEntity } from '../domain/automation.entity';
import { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import { AutomationSchedulesProcessor } from '../infrastructure/automation-schedules.processor';
import { FindAutomationRunsQuery } from '../queries/find-automation-runs/find-automation-runs.query';
import { FindAutomationRunsQueryHandler } from '../queries/find-automation-runs/find-automation-runs.query-handler';
import { FindRunHistoryQuery } from '../queries/find-run-history/find-run-history.query';
import { FindRunHistoryQueryHandler } from '../queries/find-run-history/find-run-history.query-handler';
import { routine, sessionAutomation } from './automation-rows.spec-support';
import {
  automationRepositoryFake,
  automationRunRepositoryFake,
} from './automations-ports.spec-support';

/**
 * Every change to an automation or a run carries the instant its handler read,
 * on the row's stamp and on what the change decides (a pause, the next firing,
 * when a run may start). What breaks this: a stamp left at the last change, or
 * a handler that hands on no instant or another one.
 */
const NOW = new Date('2026-12-02T10:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));
const scope = emptyScope(testId('user-1'), testId('org-1'));

describe('a change stamps the automation', () => {
  it.each<[string, AutomationEntity, (automation: AutomationEntity) => void]>([
    ['an edit', sessionAutomation(), (it) => it.change({ name: 'Weekly audit' }, NOW)],
    ['a new revision', sessionAutomation(), (it) => it.reviseSession({}, testId('user-1'), NOW)],
    [
      'a new prompt',
      routine(),
      (it) => it.reviseRoutine({ prompt: 'Look.' }, testId('user-1'), NOW),
    ],
    ['a pause', sessionAutomation(), (it) => it.pause('user', NOW)],
    [
      'a resume',
      sessionAutomation({ pausedAt: new Date('2026-12-01T00:00:00Z'), pausedReason: 'user' }),
      (it) => it.resume(NOW),
    ],
    ['a deletion', sessionAutomation(), (it) => it.delete(NOW)],
  ])('with the instant of %s', (_what, automation, change) => {
    change(automation);
    expect(automation.updatedAt).toEqual(NOW);
  });
});

describe('a change stamps the run', () => {
  const firing = {
    organizationId: testId<OrganizationId>('org-1'),
    automationId: testId<AutomationId>('automation-1'),
    revisionId: 'revision-3',
    triggerId: null,
    cause: 'manual' as const,
    causeKey: 'manual:1',
    causeSummary: { label: 'Manual run', text: '', eventType: 'manual' },
    inboundEventId: null,
    scheduledFor: null,
    requestedByUserId: testId<UserId>('user-1'),
  };
  const pending = () => AutomationRunEntity.fire(firing, new Date('2026-12-02T09:00:00.000Z'));

  it.each<[string, (run: AutomationRunEntity) => void]>([
    ['a skip', (run) => run.skip('paused', NOW)],
    ['an expiry', (run) => run.expire(NOW)],
    ['a deferral', (run) => run.defer(new Date('2026-12-02T10:05:00.000Z'), NOW)],
  ])('with the instant of %s', (_what, change) => {
    const run = pending();
    change(run);
    expect(run.updatedAt).toEqual(NOW);
  });

  it('with the instant a guard refused it before it was queued', () => {
    expect(AutomationRunEntity.skipped(firing, 'paused', NOW).updatedAt).toEqual(NOW);
  });
});

describe('a handler hands on the instant it read', () => {
  function setup(stored: AutomationEntity) {
    const inserted: AutomationEntity[] = [];
    const fired: AutomationRunEntity[] = [];
    const automations = automationRepositoryFake({
      findOneById: async () => Some(stored),
      save: vi.fn<AutomationRepositoryPort['save']>(async () => 'saved'),
      insert: async (automation) => void inserted.push(automation),
    });
    const runs = automationRunRepositoryFake({
      insertFiring: vi.fn<AutomationRunRepositoryPort['insertFiring']>(async (run) => {
        fired.push(run);
        return { runId: run.id, inserted: true };
      }),
    });
    return { automations, runs, inserted, fired, routines: new BotRoutineResolver(automations) };
  }

  it('to the pause of what ran on a host that was unpaired', async () => {
    const onHost = sessionAutomation();
    const automations = automationRepositoryFake({
      findLiveOnHostForSystem: async () => [onHost],
      saveForSystem: async () => undefined,
    });
    await new HostUnpairedPausesAutomationsDomainEventHandler(automations, clock).handle({
      aggregateId: testId('host-1'),
    });
    expect(onHost).toMatchObject({ pausedReason: 'host_unpaired', pausedAt: NOW });
  });

  it('to a pause and to a routine’s deletion', async () => {
    const paused = sessionAutomation();
    await new PauseAutomationCommandHandler(setup(paused).automations, clock).execute(
      new PauseAutomationCommand({ scope, automationId: paused.id }),
    );
    expect(paused.pausedAt).toEqual(NOW);

    const deleted = routine();
    const { routines, automations } = setup(deleted);
    await new DeleteBotRoutineCommandHandler(routines, automations, clock).execute(
      new DeleteBotRoutineCommand({ scope, botId: testId('bot-1'), routineId: deleted.id }),
    );
    expect(deleted.deletedAt).toEqual(NOW);
  });

  it('to a copy, whose schedule fires next after it', async () => {
    const { automations, inserted } = setup(sessionAutomation());
    await new DuplicateAutomationCommandHandler(automations, clock).execute(
      new DuplicateAutomationCommand({ scope, automationId: testId('automation-1') }),
    );
    expect(inserted[0]?.revision.createdAt).toEqual(NOW);
    // Friday at 9:30 in Madrid, the first of the original's Mondays and Fridays after it.
    expect(inserted[0]?.nextRunAt()).toEqual(new Date('2026-12-04T08:30:00.000Z'));
  });

  // One character past the bound and the insert fails: the copy is never made.
  it.each([
    ['cut when the original’s is the longest', 'n'.repeat(FIELD_BOUNDS.displayName.max), ''],
    ['cut before an emoji, not inside it', 'n'.repeat(FIELD_BOUNDS.displayName.max - 1), '😀'],
  ])('to a copy whose name fits, %s', async (_, kept, lost) => {
    const name = `${kept}${lost}`;
    const { automations, inserted } = setup(sessionAutomation({ name }));
    await new DuplicateAutomationCommandHandler(automations, clock).execute(
      new DuplicateAutomationCommand({ scope, automationId: testId('automation-1') }),
    );
    expect(inserted[0]?.name).toBe(kept);
  });

  it('to a new automation and to an edit of one', async () => {
    const { automations, inserted } = setup(sessionAutomation());
    const plan = new AutomationPlanFactory(
      projectLookupFake({
        findOneById: async () =>
          Some(
            ProjectEntity.createNew({
              organizationId: testId('org-1'),
              name: 'Atlas',
              slug: 'atlas',
              repositories: [],
            }),
          ),
      }),
      repositoryAccessFake({
        repositoryOf: async () => ({
          githubRepoId: 101,
          name: 'atlas',
          fullName: 'acme/atlas',
          defaultBranch: 'main',
          private: true,
          archived: false,
          pushedAt: null,
        }),
      }),
      hostAccessFake({ assertUsable: async () => ({ probedTools: null }) }),
      queryBusFake(),
    );
    const input = createAutomationSchema.parse({
      projectId: '33333333-3333-4333-8333-333333333333',
      name: 'Nightly audit',
      place: 'host',
      hostId: '44444444-4444-4444-8444-444444444444',
      agent: 'claude-code',
      launch: { permission: 'auto' },
      prompt: 'Audit the manifests.',
      repositories: [{ installationId: '55555555-5555-4555-8555-555555555555', githubRepoId: 101 }],
      triggers: [{ source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'UTC' }],
    });
    await new CreateAutomationCommandHandler(automations, plan, clock).execute(
      new CreateAutomationCommand({ scope, input }),
    );
    expect(inserted[0]).toMatchObject({ createdAt: NOW, updatedAt: NOW });
    expect(inserted[0]?.nextRunAt()).toEqual(new Date('2026-12-03T09:00:00.000Z'));

    const edited = sessionAutomation();
    await new UpdateAutomationCommandHandler(setup(edited).automations, plan, clock).execute(
      new UpdateAutomationCommand({
        scope,
        automationId: edited.id,
        input: { version: edited.version, triggers: input.triggers },
      }),
    );
    expect(edited.updatedAt).toEqual(NOW);
    expect(edited.nextRunAt()).toEqual(new Date('2026-12-03T09:00:00.000Z'));
  });

  it('to a run asked for by hand, which may start from then on', async () => {
    const byHand = setup(sessionAutomation());
    await new RunAutomationCommandHandler(byHand.automations, byHand.runs, clock).execute(
      new RunAutomationCommand({
        scope,
        automationId: testId('automation-1'),
        idempotencyKey: null,
      }),
    );
    const ofABot = setup(routine());
    await new RunBotRoutineCommandHandler(ofABot.routines, ofABot.runs, clock).execute(
      new RunBotRoutineCommand({
        scope,
        botId: testId('bot-1'),
        routineId: 'routine-1',
        idempotencyKey: null,
      }),
    );
    expect([...byHand.fired, ...ofABot.fired].map((run) => run.availableAt)).toEqual([NOW, NOW]);
  });

  it('to every step of a tick, and to the window of the runs list', async () => {
    const restageStalled = vi.fn<AutomationRunRepositoryPort['restageStalled']>(async () => 1);
    const page = vi.fn<AutomationRunRepositoryPort['page']>(async () => ({
      items: [],
      total: 0,
      counts: { all: 0, running: 0, completed: 0, failed: 0 },
    }));
    const runs = automationRunRepositoryFake({ restageStalled, page, history: async () => [] });
    const instants: Date[] = [];
    const bus = commandBusFake(async (command) => {
      instants.push((command as unknown as { now: Date }).now);
      return 0;
    });
    await new AutomationSchedulesProcessor(bus, queueFake({}), clock).process();
    expect(instants).toEqual([NOW, NOW, NOW]);

    await new RestageStalledRunsCommandHandler(runs).execute(
      new RestageStalledRunsCommand({ now: NOW }),
    );
    expect(restageStalled).toHaveBeenCalledWith({
      staleBefore: new Date('2026-12-02T09:50:00.000Z'),
      now: NOW,
      batch: expect.any(Number),
    });

    const filters = listAutomationRunsQuerySchema.parse({ window: '24h' });
    await new FindAutomationRunsQueryHandler(runs, clock).execute(
      new FindAutomationRunsQuery({ scope, filters }),
    );
    expect(page.mock.calls[0]?.[1].since).toEqual(new Date('2026-12-01T10:00:00.000Z'));

    const history = await new FindRunHistoryQueryHandler(runs, clock).execute(
      new FindRunHistoryQuery({
        scope,
        filters: runHistoryQuerySchema.parse({ timezone: 'Pacific/Kiritimati' }),
      }),
    );
    // Fourteen hours ahead, it is already the next day there.
    expect(history.days.at(-1)?.date).toBe('2026-12-03');
  });
});
