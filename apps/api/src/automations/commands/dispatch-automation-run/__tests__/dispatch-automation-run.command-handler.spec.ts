import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import type { AutomationId, SessionId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { HostErrors } from '../../../../hosts/domain/hosts.errors';
import { inboundEventLookupFake } from '../../../../inbound-events/__tests__/inbound-events-ports.spec-support';
import { ownerScopeResolverFake } from '../../../__tests__/automations-collaborators.spec-support';
import {
  automationRepositoryFake,
  automationRunRepositoryFake,
  automationRunTargetFake,
  automationSettingsRepositoryFake,
} from '../../../__tests__/automations-ports.spec-support';
import { AutomationLimitsResolver } from '../../../application/automation-limits.resolver';
import type {
  AutomationRunTargetPort,
  RunTargetDecision,
} from '../../../application/runs/automation-run-target.port';
import { AutomationRunTargetRegistry } from '../../../application/runs/automation-run-target.registry';
import { RunDispatchResolver } from '../../../application/runs/run-dispatch.resolver';
import { AutomationEntity } from '../../../domain/automation.entity';
import { AutomationRunEntity } from '../../../domain/runs/automation-run.entity';
import { runRefusalOf } from '../../../domain/runs/run-refusal.policy';
import { triggerFromInput } from '../../../domain/triggers/trigger-config.policy';
import { DispatchAutomationRunCommand } from '../dispatch-automation-run.command';
import { DispatchAutomationRunCommandHandler } from '../dispatch-automation-run.command-handler';

const ownerScope = emptyScope(testId('user-1'), testId('org-1'));
const NOW = Time.fromDate(new Date('2026-12-30T10:00:00Z'));
const LAUNCH_TAKES = Duration.minutes(2);

/**
 * The dispatcher's seam with what a run starts: the
 * shared guards decide first, the automation's target decides and launches
 * second, and what the target says — a launch, a refusal, a fault — is what
 * the run records. The session target's own guards and launch are the
 * integration suite's; here the target is a stand-in, so the dispatcher is
 * proven against the port rather than against sessions.
 */
function automation(active = true) {
  return AutomationEntity.createNew({
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    ownerUserId: testId('user-1'),
    name: 'Nightly audit',
    revision: {
      place: 'host',
      hostId: testId('host-1'),
      agent: 'claude-code',
      model: null,
      permission: 'auto',
      effort: null,
      prompt: 'Audit the manifests.',
      repositories: [{ installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' }],
      createdByUserId: testId('user-1'),
    },
    triggers: [
      triggerFromInput(
        { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'Europe/Madrid' },
        0,
      ),
    ],
    active,
    now: NOW.toDate(),
  });
}

function pendingRun(
  automationId: AutomationId,
  cause: 'manual' | 'schedule' = 'schedule',
  firedAt = NOW,
) {
  return AutomationRunEntity.fire(
    {
      organizationId: testId('org-1'),
      automationId,
      revisionId: 'r-1',
      triggerId: null,
      cause,
      causeKey: `${cause}:1`,
      causeSummary: { label: 'Nightly', text: '', eventType: cause },
      inboundEventId: null,
      scheduledFor: null,
      requestedByUserId: testId('user-1'),
    },
    firedAt.toDate(),
  );
}

function stubTarget(
  overrides: Partial<AutomationRunTargetPort<string>> = {},
): AutomationRunTargetPort<string> {
  return automationRunTargetFake({
    kind: 'session',
    findLaunched: async () => null,
    recover: async () => null,
    decide: vi.fn(
      async ({ automation }): Promise<RunTargetDecision<string>> => ({
        kind: 'launch',
        input: 'the input',
        revisionId: automation.revision.id,
      }),
    ),
    launch: vi.fn(async () => ({
      kind: 'session' as const,
      sessionId: testId<SessionId>('session-1'),
    })),
    refusalOf: (error: unknown) => runRefusalOf(error instanceof AppError ? error.code : undefined),
    ...overrides,
  });
}

function setup(entity: AutomationEntity, run: AutomationRunEntity, target = stubTarget()) {
  const clock = new FakeClock(NOW);
  const save = vi.fn(async () => undefined);
  const runs = automationRunRepositoryFake({
    findOneForSystem: vi.fn(async () => Some(run)),
    save,
  });
  const saveForSystem = vi.fn(async () => undefined);
  const automations = automationRepositoryFake({
    findOneByIdForSystem: vi.fn(async () => Some(entity)),
    saveForSystem,
  });
  const settings = automationSettingsRepositoryFake({
    find: vi.fn(async () => ({})),
  });
  const config = new ConfigService({});
  const owners = ownerScopeResolverFake({
    resolve: vi.fn(async () => ownerScope),
  });
  const registry = new AutomationRunTargetRegistry();
  registry.registerAll([target]);
  const handler = new DispatchAutomationRunCommandHandler(
    runs,
    automations,
    new RunDispatchResolver(
      new AutomationLimitsResolver(settings, config),
      owners,
      registry,
      // These runs fire on a schedule, so no event is ever looked up.
      inboundEventLookupFake(),
    ),
    clock,
  );
  const dispatch = () =>
    handler.execute(
      new DispatchAutomationRunCommand({ runId: run.id, metadata: { correlationId: 'job-corr' } }),
    );
  return { dispatch, target, save, saveForSystem, clock };
}

describe('dispatching a run through its target', () => {
  it('records the session the target launched, with what the target decided to launch', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    const { dispatch, target, save } = setup(entity, run);

    await expect(dispatch()).resolves.toBe('dispatched');
    // Its events stay traceable to the job that dispatched it.
    expect(save).toHaveBeenCalledWith(run, 'job-corr');

    expect(target.launch).toHaveBeenCalledWith(
      expect.objectContaining({ run, automation: entity, scope: ownerScope }),
      'the input',
    );
    expect(run).toMatchObject({
      outcome: 'dispatched',
      sessionId: 'session-1',
      revisionId: entity.revision.id,
    });
  });

  // What breaks this: a launch that took minutes recorded as if it had started when it was decided.
  it('dates a launch, and a refusal with its pause, by when the target answered', async () => {
    const answered = NOW.add(LAUNCH_TAKES).toDate();
    const started = automation();
    const run = pendingRun(started.id);
    const launching = setup(started, run);
    vi.mocked(launching.target.launch).mockImplementation(async () => {
      launching.clock.advance(LAUNCH_TAKES);
      return { kind: 'session', sessionId: testId<SessionId>('session-1') };
    });
    await launching.dispatch();
    expect(run).toMatchObject({ dispatchedAt: answered, updatedAt: answered });

    const entity = automation();
    const refusedRun = pendingRun(entity.id);
    const refusing = setup(entity, refusedRun);
    vi.mocked(refusing.target.launch).mockImplementation(async () => {
      refusing.clock.advance(LAUNCH_TAKES);
      throw new AppError(HostErrors.NOT_FOUND);
    });
    await refusing.dispatch();
    expect(refusedRun).toMatchObject({ outcome: 'skipped', updatedAt: answered });
    expect(entity.pausedAt).toEqual(answered);
  });

  it('leaves a run whose turn is more than a second away to its own job', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    run.defer(NOW.add(Duration.milliseconds(1_001)).toDate(), NOW.toDate());
    const { dispatch, target, clock } = setup(entity, run);
    await expect(dispatch()).resolves.toBe('not-yet');
    expect(target.launch).not.toHaveBeenCalled();

    clock.advance(Duration.milliseconds(1));
    await expect(dispatch()).resolves.toBe('dispatched');
  });

  it('never asks the target about a run the shared guards turned away', async () => {
    const entity = automation(false);
    const run = pendingRun(entity.id);
    const { dispatch, target } = setup(entity, run);

    await expect(dispatch()).resolves.toBe('paused');

    expect(target.decide).not.toHaveBeenCalled();
    expect(run).toMatchObject({
      outcome: 'skipped',
      skipReason: 'paused',
      updatedAt: NOW.toDate(),
    });
  });

  // What breaks this: a guard weighed before what an earlier attempt launched.
  it('records what an earlier attempt launched before any guard, at the revision it launched', async () => {
    const entity = automation(false);
    const run = pendingRun(entity.id, 'schedule', NOW.subtract(Duration.minutes(5)));
    const { dispatch, target, save } = setup(
      entity,
      run,
      stubTarget({
        findLaunched: vi.fn(async () => ({
          ref: { kind: 'session' as const, sessionId: testId<SessionId>('session-earlier') },
          revisionId: 'r-earlier',
        })),
      }),
    );

    await expect(dispatch()).resolves.toBe('dispatched');

    expect(target.decide).not.toHaveBeenCalled();
    expect(target.launch).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
    expect(run).toMatchObject({
      outcome: 'dispatched',
      sessionId: 'session-earlier',
      revisionId: 'r-earlier',
      dispatchedAt: NOW.toDate(),
      updatedAt: NOW.toDate(),
    });
  });

  // What breaks this: a run too old to start left pending, which every sweep queues again.
  it('expires a run too old to start, and launches nothing', async () => {
    const entity = automation();
    const run = pendingRun(entity.id, 'schedule', NOW.subtract(Duration.days(2)));
    const { dispatch, target, save } = setup(entity, run);

    await expect(dispatch()).resolves.toBe('expired');

    expect(run).toMatchObject({ outcome: 'expired', updatedAt: NOW.toDate() });
    expect(save).toHaveBeenCalledTimes(1);
    expect(target.launch).not.toHaveBeenCalled();
  });

  // What breaks this: a paused automation's run reaching the target's launch, whatever recovery says.
  it.each([
    [
      'records what it finds',
      {
        kind: 'launched' as const,
        ref: { kind: 'session' as const, sessionId: testId<SessionId>('session-earlier') },
        revisionId: 'r-earlier',
      },
      { outcome: 'dispatched', sessionId: 'session-earlier', revisionId: 'r-earlier' },
    ],
    [
      'waits when it is too early to say',
      { kind: 'defer' as const, until: new Date('2028-03-01T00:00:00.000Z') },
      { outcome: 'pending', availableAt: new Date('2028-03-01T00:00:00.000Z') },
    ],
    ['settles when there is nothing', null, { outcome: 'skipped', skipReason: 'paused' }],
  ])('only recovers a paused automation’s run, and %s', async (_, recovered, settled) => {
    const entity = automation(false);
    const run = pendingRun(entity.id);
    const { dispatch, target } = setup(
      entity,
      run,
      stubTarget({ recover: vi.fn(async () => recovered) }),
    );

    await dispatch();

    expect(target.decide).not.toHaveBeenCalled();
    expect(target.launch).not.toHaveBeenCalled();
    expect(run).toMatchObject(settled);
  });

  it('keeps a deferral the target asks for, and launches nothing', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    const until = NOW.add(Duration.minutes(1)).toDate();
    const { dispatch, target } = setup(
      entity,
      run,
      stubTarget({ decide: vi.fn(async () => ({ kind: 'defer' as const, until })) }),
    );

    await expect(dispatch()).resolves.toBe('deferred');

    expect(target.launch).not.toHaveBeenCalled();
    expect(run).toMatchObject({
      outcome: 'pending',
      availableAt: until,
      updatedAt: NOW.toDate(),
    });
  });

  it('skips a run the target refused at launch, and pauses the automation when it would keep failing', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    const refused = new AppError(HostErrors.NOT_FOUND);
    const { dispatch, saveForSystem } = setup(
      entity,
      run,
      stubTarget({ launch: vi.fn(async () => Promise.reject(refused)) }),
    );

    await expect(dispatch()).resolves.toBe('not_launchable');

    expect(run).toMatchObject({ outcome: 'skipped', skipReason: 'not_launchable' });
    expect(entity.isPaused).toBe(true);
    expect(saveForSystem).toHaveBeenCalledWith(entity);
  });

  // Regression: a pause that lost to an edit failed the job after its run was already settled.
  it('settles the run, and leaves the automation to its next one, when an edit beat the pause', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    const { dispatch, saveForSystem } = setup(
      entity,
      run,
      stubTarget({
        launch: vi.fn(async () => Promise.reject(new AppError(HostErrors.NOT_FOUND))),
      }),
    );
    saveForSystem.mockRejectedValueOnce(new VersionConflictException('edited'));
    await expect(dispatch()).resolves.toBe('not_launchable');

    const other = setup(
      automation(),
      pendingRun(entity.id),
      stubTarget({
        launch: vi.fn(async () => Promise.reject(new AppError(HostErrors.NOT_FOUND))),
      }),
    );
    other.saveForSystem.mockRejectedValueOnce(new Error('the database is down'));
    await expect(other.dispatch()).rejects.toThrow('the database is down');
  });

  // What breaks this: a retry of what an automation used to run pausing it for a key it no longer needs.
  it('does not pause an automation edited since the revision that was refused', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    const { dispatch, saveForSystem } = setup(
      entity,
      run,
      stubTarget({
        decide: vi.fn(async () => ({
          kind: 'launch' as const,
          input: 'the input',
          revisionId: 'r-earlier',
        })),
        launch: vi.fn(async () => Promise.reject(new AppError(HostErrors.NOT_FOUND))),
      }),
    );

    await expect(dispatch()).resolves.toBe('not_launchable');

    expect(run).toMatchObject({ outcome: 'skipped', skipReason: 'not_launchable' });
    expect(entity.isPaused).toBe(false);
    expect(saveForSystem).not.toHaveBeenCalled();
  });

  it('leaves the run pending on a fault the target does not recognise, so the queue retries it', async () => {
    const entity = automation();
    const run = pendingRun(entity.id);
    const { dispatch, save } = setup(
      entity,
      run,
      stubTarget({ launch: vi.fn(async () => Promise.reject(new Error('relay down'))) }),
    );

    await expect(dispatch()).rejects.toThrow('relay down');

    expect(run.isPending).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

describe('what dispatching a run logs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('warns once with the run, the target and the refusal code when the target refuses, and nothing more', async () => {
    const logs = spyOnLogs();
    const entity = automation();
    const run = pendingRun(entity.id);
    const refused = new AppError(HostErrors.NOT_FOUND, { detail: 'secret detail' });
    const { dispatch } = setup(
      entity,
      run,
      stubTarget({ launch: vi.fn(async () => Promise.reject(refused)) }),
    );

    await dispatch();

    // The record is exactly these fields: not the error, its detail or the prompt.
    expect(logs.warn).toHaveBeenCalledTimes(1);
    expect(logs.warn.mock.calls[0]).toStrictEqual([
      {
        message: 'An automation run was refused at dispatch',
        runId: run.id,
        target: 'session',
        code: 'HOSTS_001',
      },
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('logs nothing for a run it launched, skipped or left to the queue to retry', async () => {
    const logs = spyOnLogs();
    const launched = automation();
    await setup(launched, pendingRun(launched.id)).dispatch();
    const paused = automation(false);
    await setup(paused, pendingRun(paused.id)).dispatch();
    const faulted = automation();
    await expect(
      setup(
        faulted,
        pendingRun(faulted.id),
        stubTarget({ launch: vi.fn(async () => Promise.reject(new Error('relay down'))) }),
      ).dispatch(),
    ).rejects.toThrow('relay down');

    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});

describe('the run-target registry', () => {
  it('refuses a second adapter for a kind, so two modules cannot both claim one at boot', () => {
    const registry = new AutomationRunTargetRegistry();
    registry.registerAll([stubTarget()]);
    expect(() => registry.registerAll([stubTarget()])).toThrow(
      'Two adapters were contributed for the run target session',
    );
  });

  it('fails loudly for a kind nobody contributed, instead of skipping the run as refused', () => {
    expect(() => new AutomationRunTargetRegistry().get('session')).toThrow(
      'No adapter was contributed for the run target session',
    );
  });
});
