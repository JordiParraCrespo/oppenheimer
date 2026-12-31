import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AccessScope, emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import type { AutomationId, OrganizationId } from '@oppenheimer/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { StopSessionCommand } from '../../sessions/commands/stop-session/stop-session.command';
import { SessionErrors } from '../../sessions/domain/sessions.errors';
import { AutomationLimitsResolver } from '../application/automation-limits.resolver';
import { EnforceRunLimitsCommand } from '../commands/enforce-run-limits/enforce-run-limits.command';
import { EnforceRunLimitsCommandHandler } from '../commands/enforce-run-limits/enforce-run-limits.command-handler';
import type {
  AutomationRunRepositoryPort,
  LiveRun,
} from '../database/automation-run.repository.port';
import type { AutomationSettingsRepositoryPort } from '../database/automation-settings.repository.port';
import { sessionAutomation } from './automation-rows.spec-support';
import { ownerScopeResolverFake } from './automations-collaborators.spec-support';
import {
  automationRepositoryFake,
  automationRunRepositoryFake,
} from './automations-ports.spec-support';

const now = new Date('2026-09-27T10:00:00Z');
const HOUR_SECONDS = Duration.hours(1).toSeconds();
const OWNER_SCOPE = emptyScope(testId('user-1'), testId('org-1'));

function live(runId: string, automationId: AutomationId, hoursAgo: number): LiveRun {
  return {
    runId,
    organizationId: testId('org-1'),
    automationId,
    sessionId: testId(`session-${runId}`),
    dispatchedAt: Time.fromDate(now).subtract(Duration.hours(hoursAgo)).toDate(),
  };
}

function setup(candidates: LiveRun[]) {
  const findLiveDispatchedBefore = vi.fn<AutomationRunRepositoryPort['findLiveDispatchedBefore']>(
    async () => candidates,
  );
  const runs = automationRunRepositoryFake({ findLiveDispatchedBefore });
  const findManyByIdForSystem = vi.fn(async (ids: readonly string[]) =>
    ids.filter((id) => id !== 'gone').map((id) => sessionAutomation({}, testId(id))),
  );
  const automations = automationRepositoryFake({ findManyByIdForSystem });
  const settings: AutomationSettingsRepositoryPort = {
    find: vi.fn(async () => ({ maxRunSeconds: HOUR_SECONDS })),
    findMany: vi.fn(
      async (ids: readonly string[]) =>
        new Map(ids.map((id) => [id, { maxRunSeconds: HOUR_SECONDS }])),
    ),
    upsert: vi.fn(),
  };
  const config = new ConfigService({});
  const resolve = vi.fn(async (_organizationId: string, _userId: string) =>
    Promise.resolve<AccessScope | null>(OWNER_SCOPE),
  );
  const owners = ownerScopeResolverFake({ resolve });
  const execute = vi.fn(async (_command: unknown): Promise<unknown> => undefined);
  const commandBus = commandBusFake(execute);
  const handler = new EnforceRunLimitsCommandHandler(
    runs,
    automations,
    new AutomationLimitsResolver(settings, config),
    owners,
    commandBus,
  );
  return { handler, settings, findLiveDispatchedBefore, findManyByIdForSystem, resolve, execute };
}

describe('EnforceRunLimitsCommandHandler', () => {
  it('weighs only runs dispatched since the platform ceiling plus an hour', async () => {
    const { handler, findLiveDispatchedBefore } = setup([]);
    await handler.execute(new EnforceRunLimitsCommand({ now }));
    const [before, notBefore, batch] = findLiveDispatchedBefore.mock.calls[0];
    expect(before.toISOString()).toBe('2026-09-27T09:59:00.000Z');
    // The platform's ceiling is six hours; the grace one more.
    expect(notBefore.toISOString()).toBe('2026-09-27T03:00:00.000Z');
    expect(batch).toBe(200);
  });

  it('loads the automations in one read and each owner scope once, however many of its runs are over', async () => {
    const { handler, findManyByIdForSystem, resolve, execute } = setup([
      live('run-1', testId('automation-1'), 2),
      live('run-2', testId('automation-1'), 3),
      live('run-3', testId('gone'), 2),
      live('run-4', testId('gone'), 4),
      live('run-5', testId('automation-1'), 0.5), // within its limit
    ]);
    expect(await handler.execute(new EnforceRunLimitsCommand({ now }))).toBe(2);
    expect(findManyByIdForSystem.mock.calls).toEqual([[['automation-1', 'gone']]]);
    expect(resolve.mock.calls).toEqual([['org-1', sessionAutomation().ownerUserId]]);
    // Each its own session, stopped as the owner.
    expect(execute.mock.calls.map(([command]) => command)).toEqual(
      ['session-run-1', 'session-run-2'].map((sessionId) =>
        expect.objectContaining({ sessionId, scope: OWNER_SCOPE }),
      ),
    );
    expect(execute.mock.calls[0]?.[0]).toBeInstanceOf(StopSessionCommand);
  });

  it('leaves a run that is at its limit and not past it', async () => {
    const { handler, execute } = setup([live('run-1', testId('automation-1'), 1)]);
    expect(await handler.execute(new EnforceRunLimitsCommand({ now }))).toBe(0);
    expect(execute).not.toHaveBeenCalled();
  });

  // Regression: a stop that failed for any reason but a refusal ended the sweep.
  it('stops the runs after one that fails, then throws that failure', async () => {
    const { handler, execute } = setup([
      live('run-1', testId('automation-1'), 2),
      live('run-2', testId('automation-1'), 3),
    ]);
    execute.mockRejectedValueOnce(new Error('the relay went away'));

    await expect(handler.execute(new EnforceRunLimitsCommand({ now }))).rejects.toThrow(
      'the relay went away',
    );
    expect(execute).toHaveBeenCalledTimes(2);
  });
});

describe('the limits a sweep reads', () => {
  // What breaks this: a read per workspace on every sweep, or one workspace's
  // runs weighed against another's limit.
  it('reads every workspace’s limit at once and weighs each run against its own', async () => {
    const runs = ['org-1', 'org-2', 'org-3'].map((org, n) => ({
      ...live(`run-${n + 1}`, testId(`automation-${n + 1}`), 2),
      organizationId: testId<OrganizationId>(org),
    }));
    const { handler, settings, execute } = setup(runs);
    vi.mocked(settings.findMany).mockResolvedValue(
      new Map([
        ['org-1', { maxRunSeconds: HOUR_SECONDS }],
        ['org-2', { maxRunSeconds: Duration.hours(3).toSeconds() }],
        ['org-3', { maxRunSeconds: HOUR_SECONDS }],
      ]),
    );

    expect(await handler.execute(new EnforceRunLimitsCommand({ now }))).toBe(2);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(settings.findMany).toHaveBeenCalledTimes(1);
    expect(settings.findMany).toHaveBeenCalledWith(['org-1', 'org-2', 'org-3']);
    expect(settings.find).not.toHaveBeenCalled();
  });
});

describe('what enforcing run limits logs', () => {
  afterEach(() => vi.restoreAllMocks());

  function spyOnLogs() {
    return {
      log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
      warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
      error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
    };
  }

  it('warns once per run the stop refused, with only the run and the code', async () => {
    const logs = spyOnLogs();
    const { handler, execute } = setup([
      live('run-1', testId('automation-1'), 2),
      live('run-2', testId('automation-1'), 3),
    ]);
    execute
      .mockRejectedValueOnce(new AppError(SessionErrors.NOT_FOUND, { detail: 'secret detail' }))
      .mockResolvedValueOnce(undefined);

    expect(await handler.execute(new EnforceRunLimitsCommand({ now }))).toBe(1);

    expect(logs.warn).toHaveBeenCalledTimes(1);
    expect(logs.warn.mock.calls[0]).toStrictEqual([
      {
        message: 'A run past its limit could not be stopped',
        runId: 'run-1',
        code: SessionErrors.NOT_FOUND.code,
      },
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  // What breaks this: a run left running past its limit with nothing to say so.
  it('names each run it leaves running and why', async () => {
    const logs = spyOnLogs();
    const { handler, resolve, execute } = setup([
      live('run-1', testId('gone'), 2),
      live('run-2', testId('automation-1'), 2),
    ]);
    resolve.mockResolvedValue(null);

    expect(await handler.execute(new EnforceRunLimitsCommand({ now }))).toBe(0);

    expect(execute).not.toHaveBeenCalled();
    expect(logs.warn.mock.calls).toEqual([
      [
        {
          message: 'A run past its limit was left running',
          runId: 'run-1',
          reason: 'automation_gone',
        },
      ],
      [{ message: 'A run past its limit was left running', runId: 'run-2', reason: 'owner_left' }],
    ]);
  });

  it('logs every failure with its run, though it throws only the first', async () => {
    const logs = spyOnLogs();
    const { handler, execute } = setup([
      live('run-1', testId('automation-1'), 2),
      live('run-2', testId('automation-1'), 3),
    ]);
    execute.mockRejectedValue(new Error('the relay went away'));

    await expect(handler.execute(new EnforceRunLimitsCommand({ now }))).rejects.toThrow();

    expect(logs.error.mock.calls.map(([entry]) => entry)).toEqual(
      ['run-1', 'run-2'].map((runId) => ({
        message: 'Stopping a run past its limit failed',
        runId,
        error: expect.anything(),
      })),
    );
  });

  it('logs nothing for runs it stopped or did not weigh', async () => {
    const logs = spyOnLogs();
    const { handler } = setup([
      live('run-1', testId('automation-1'), 2),
      live('run-2', testId('automation-1'), 0.5),
    ]);

    expect(await handler.execute(new EnforceRunLimitsCommand({ now }))).toBe(1);

    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
