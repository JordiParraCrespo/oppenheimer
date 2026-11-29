import type { QueryBus } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { MailErrors } from '../../../../mail/domain/mail.errors';
import { AutomationPlanFactory } from '../../../application/automation-plan.factory';
import { BotRoutineResolver } from '../../../application/bot-routine.resolver';
import type { AutomationRepositoryPort } from '../../../database/automation.repository.port';
import { AutomationEntity } from '../../../domain/automation.entity';
import { triggerFromInput } from '../../../domain/trigger-config.policy';
import { SaveBotRoutineCommand } from '../save-bot-routine.command';
import { SaveBotRoutineCommandHandler } from '../save-bot-routine.command-handler';

/**
 * Saving a bot's routine: an edit of what it runs or
 * when takes the scopes of the credential that made it, so a routine never
 * runs wider than its last editor; a pause or a resume leaves them alone.
 * What breaks this: an edit through a narrow API token leaving the routine on
 * a browser session's unlimited reach, a pause from the console widening a
 * routine a token saved, or a routine set to watch a Gmail account its owner
 * does not hold, or a Slack channel its bot's app cannot read. The column
 * round trip is the integration suite's.
 */
function setup(mailAccount: () => Promise<unknown> = async () => ({ isActive: true })) {
  const routine = AutomationEntity.createRoutine({
    organizationId: 'org-1',
    ownerUserId: 'owner-1',
    botId: 'bot-1',
    name: 'Morning PR digest',
    prompt: 'List the open pull requests.',
    triggers: [
      triggerFromInput(
        { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'UTC' },
        0,
      ),
    ],
    active: true,
    credentialScopes: ['automations:write'],
    now: new Date(),
  });
  const save = vi.fn<AutomationRepositoryPort['save']>(async () => 'saved');
  const automations = {
    findOneById: vi.fn(async () => Some(routine)),
    save,
  } as unknown as AutomationRepositoryPort;
  const execute = vi.fn(mailAccount);
  const queryBus = { execute } as unknown as QueryBus;
  const handler = new SaveBotRoutineCommandHandler(
    automations,
    new AutomationPlanFactory({} as never, {} as never, {} as never, queryBus),
    new BotRoutineResolver(automations),
  );
  const saveWith = (
    changes: SaveBotRoutineCommand['changes'],
    scopes: SaveBotRoutineCommand['credentialScopes'],
  ) =>
    handler.execute(
      new SaveBotRoutineCommand({
        scope: emptyScope('owner-1', 'org-1'),
        botId: 'bot-1',
        routineId: routine.id,
        changes,
        credentialScopes: scopes,
      }),
    );
  return { routine, save, saveWith, execute };
}

describe('SaveBotRoutineCommandHandler', () => {
  it('gives an edited routine the scopes of the credential behind the edit', async () => {
    const { routine, save, saveWith } = setup();
    await saveWith({ prompt: 'List the open pull requests and their checks.' }, [
      'automations:read',
    ]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(routine.target).toMatchObject({ credentialScopes: ['automations:read'] });
  });

  it('leaves the scopes alone when the name and prompt sent are the ones it has', async () => {
    const { routine, saveWith } = setup();
    await saveWith({ name: 'Morning PR digest', prompt: 'List the open pull requests.' }, [
      'automations:read',
    ]);
    expect(routine.target).toMatchObject({ credentialScopes: ['automations:write'] });
  });

  it('leaves the scopes as they were on a pause from a browser session', async () => {
    const { routine, saveWith } = setup();
    await saveWith({ enabled: false }, null);
    expect(routine.isPaused).toBe(true);
    expect(routine.target).toMatchObject({ credentialScopes: ['automations:write'] });
  });

  it('refuses to watch a Gmail account the owner does not hold, and saves nothing', async () => {
    const { save, saveWith } = setup(async () => {
      throw new AppError(MailErrors.GMAIL_NOT_CONNECTED);
    });
    await expect(
      saveWith(
        {
          triggers: [
            {
              source: 'gmail',
              event: 'mail_received',
              connectionId: '0d9f6a4e-0000-4000-8000-000000000001',
              query: null,
            },
          ],
        },
        null,
      ),
    ).rejects.toMatchObject({ code: 'AUTOMATIONS_009' });
    expect(save).not.toHaveBeenCalled();
  });

  it('lets a failure other than a missing account surface as itself, not as AUTOMATIONS_009', async () => {
    const { save, saveWith } = setup(async () => {
      throw new Error('the database went away');
    });
    await expect(
      saveWith(
        {
          triggers: [
            {
              source: 'gmail',
              event: 'mail_received',
              connectionId: '0d9f6a4e-0000-4000-8000-000000000001',
              query: null,
            },
          ],
        },
        null,
      ),
    ).rejects.toThrow('the database went away');
    expect(save).not.toHaveBeenCalled();
  });

  describe('a routine watching Slack channels', () => {
    const slack = (channels: string[]) => ({
      triggers: [
        {
          source: 'slack' as const,
          event: 'channel_message' as const,
          channels,
          author: null,
          threadReplies: false,
        },
      ],
    });

    it('asks the bot’s own app about each channel, and stores the triggers against that app', async () => {
      const { routine, save, saveWith, execute } = setup(async () => ({
        accountId: 'acct-1',
        channels: [{ channel: 'C0ALERTS', name: 'alerts', access: 'readable' }],
      }));
      await saveWith(slack(['C0ALERTS']), null);
      expect(execute.mock.calls[0][0]).toMatchObject({
        organizationId: 'org-1',
        botId: 'bot-1',
        channels: ['C0ALERTS'],
      });
      expect(save).toHaveBeenCalledTimes(1);
      expect(routine.triggers[0]).toMatchObject({
        source: 'slack',
        config: { accountId: 'acct-1', channels: ['C0ALERTS'], threadReplies: false },
      });
    });

    it('refuses a channel the app is not in, or cannot read, with AUTOMATIONS_016 that says why, and saves nothing', async () => {
      const { save, saveWith } = setup(async () => ({
        accountId: 'acct-1',
        channels: [
          { channel: 'C0ALERTS', name: 'alerts', access: 'readable' },
          { channel: 'C0OPS', name: 'ops', access: 'not_in_channel' },
          { channel: 'C0SEC', name: null, access: 'missing_scope' },
        ],
      }));
      const refused = await saveWith(slack(['C0ALERTS', 'C0OPS', 'C0SEC']), null).catch(
        (error: unknown) => error,
      );
      expect(refused).toMatchObject({
        code: 'AUTOMATIONS_016',
        extensions: {
          channels: [
            { channel: 'C0OPS', access: 'not_in_channel' },
            { channel: 'C0SEC', access: 'missing_scope' },
          ],
        },
      });
      expect((refused as AppError).detail).toContain('#ops (C0OPS): the app is not in the channel');
      expect((refused as AppError).detail).toContain('reinstall it from the manifest');
      expect(save).not.toHaveBeenCalled();
    });

    it('refuses a bot with no Slack app, or one whose token Slack refused, and saves nothing', async () => {
      for (const check of [
        { accountId: null, channels: [{ channel: 'C0ALERTS', name: null, access: 'no_app' }] },
        { accountId: 'acct-1', channels: [{ channel: 'C0ALERTS', name: null, access: 'revoked' }] },
      ]) {
        const { save, saveWith } = setup(async () => check);
        await expect(saveWith(slack(['C0ALERTS']), null)).rejects.toMatchObject({
          code: 'AUTOMATIONS_016',
        });
        expect(save).not.toHaveBeenCalled();
      }
    });
  });
});
