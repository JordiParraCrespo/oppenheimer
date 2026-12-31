import { emptyScope } from '@oppenheimer/backend-authz';
import { systemClock } from '@oppenheimer/backend-core';
import type { BotId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { BotRoutineResolver } from '../application/routines/bot-routine.resolver';
import { DeleteBotRoutineCommand } from '../commands/delete-bot-routine/delete-bot-routine.command';
import { DeleteBotRoutineCommandHandler } from '../commands/delete-bot-routine/delete-bot-routine.command-handler';
import { RevokeRoutineWebhookCommand } from '../commands/revoke-routine-webhook/revoke-routine-webhook.command';
import { RevokeRoutineWebhookCommandHandler } from '../commands/revoke-routine-webhook/revoke-routine-webhook.command-handler';
import { RunBotRoutineCommand } from '../commands/run-bot-routine/run-bot-routine.command';
import { RunBotRoutineCommandHandler } from '../commands/run-bot-routine/run-bot-routine.command-handler';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import { AutomationEntity } from '../domain/automation.entity';
import { triggerFromInput } from '../domain/triggers/trigger-config.policy';
import {
  automationRepositoryFake,
  automationRunRepositoryFake,
  automationWebhookRepositoryFake,
} from './automations-ports.spec-support';

/**
 * Run now, Delete and revoking a webhook URL for a bot (its Routines tab and its own tool) name the
 * bot, and act only on that bot's routine, through
 * the one `BotRoutineResolver` that Save uses too. What breaks this:
 * one bot's tab running or deleting another bot's routine by its id, or closing
 * its URL, or a session automation's. None answers anything but not found, and
 * none writes.
 */
function setup() {
  const routine = AutomationEntity.createRoutine({
    organizationId: testId('org-1'),
    ownerUserId: testId('owner-1'),
    botId: testId('bot-1'),
    name: 'Morning PR digest',
    prompt: 'List the open pull requests.',
    triggers: [
      triggerFromInput(
        { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'UTC' },
        0,
      ),
    ],
    active: true,
    credentialScopes: null,
    now: new Date(),
  });
  const save = vi.fn<AutomationRepositoryPort['save']>(async () => 'saved');
  const automations = automationRepositoryFake({
    findOneById: vi.fn(async () => Some(routine)),
    save,
  });
  const insertFiring = vi.fn<AutomationRunRepositoryPort['insertFiring']>(async () => ({
    runId: 'run-1',
    inserted: true,
  }));
  const runs = automationRunRepositoryFake({ insertFiring });
  const webhooks = automationWebhookRepositoryFake({ revoke: async () => undefined });
  return {
    routine,
    webhooks,
    revoke: new RevokeRoutineWebhookCommandHandler(new BotRoutineResolver(automations), webhooks),
    save,
    insertFiring,
    run: new RunBotRoutineCommandHandler(new BotRoutineResolver(automations), runs, systemClock),
    remove: new DeleteBotRoutineCommandHandler(
      new BotRoutineResolver(automations),
      automations,
      systemClock,
    ),
  };
}

const scope = emptyScope(testId('owner-1'), testId('org-1'));

describe("a bot's routine, run or deleted from its tab", () => {
  it('runs and deletes the routine of the bot the path names', async () => {
    const { routine, run, remove, insertFiring, save } = setup();
    await run.execute(
      new RunBotRoutineCommand({
        scope,
        botId: testId('bot-1'),
        routineId: routine.id,
        idempotencyKey: null,
      }),
    );
    await remove.execute(
      new DeleteBotRoutineCommand({ scope, botId: testId('bot-1'), routineId: routine.id }),
    );
    expect(insertFiring).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("answers another bot's routine as not found, and runs or deletes nothing", async () => {
    const { routine, run, remove, insertFiring, save } = setup();
    await expect(
      run.execute(
        new RunBotRoutineCommand({
          scope,
          botId: testId('bot-2'),
          routineId: routine.id,
          idempotencyKey: null,
        }),
      ),
    ).rejects.toMatchObject({ code: 'AUTOMATIONS_001' });
    await expect(
      remove.execute(
        new DeleteBotRoutineCommand({ scope, botId: testId('bot-2'), routineId: routine.id }),
      ),
    ).rejects.toMatchObject({ code: 'AUTOMATIONS_001' });
    expect(insertFiring).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("revokes the URL of the named bot's routine, and never another bot's", async () => {
    const { routine, revoke, webhooks } = setup();
    const revokeFor = (botId: BotId) =>
      revoke.execute(new RevokeRoutineWebhookCommand({ scope, botId, routineId: routine.id }));

    await expect(revokeFor(testId('bot-2'))).rejects.toMatchObject({ code: 'AUTOMATIONS_001' });
    expect(webhooks.revoke).not.toHaveBeenCalled();

    await revokeFor(testId('bot-1'));
    expect(webhooks.revoke).toHaveBeenCalledWith('org-1', routine.id);
  });
});
