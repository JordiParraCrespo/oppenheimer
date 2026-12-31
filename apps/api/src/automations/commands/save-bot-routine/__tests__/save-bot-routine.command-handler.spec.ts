import { emptyScope } from '@oppenheimer/backend-authz';
import { type AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { repositoryAccessFake } from '../../../../github/__tests__/github-ports.spec-support';
import { hostAccessFake } from '../../../../hosts/__tests__/hosts-ports.spec-support';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { automationRepositoryFake } from '../../../__tests__/automations-ports.spec-support';
import { AutomationPlanFactory } from '../../../application/automation-plan.factory';
import { BotRoutineResolver } from '../../../application/routines/bot-routine.resolver';
import type { AutomationRepositoryPort } from '../../../database/automation.repository.port';
import { AutomationEntity } from '../../../domain/automation.entity';
import { subjectsOf } from '../../../domain/triggers/trigger-address.policy';
import { triggerFromInput } from '../../../domain/triggers/trigger-config.policy';
import { SaveBotRoutineCommand } from '../save-bot-routine.command';
import { SaveBotRoutineCommandHandler } from '../save-bot-routine.command-handler';

const CREATED_AT = new Date('2026-12-01T10:00:00Z');
const NOW = new Date('2026-12-30T10:00:00Z');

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
function setup(mailAccount: () => Promise<unknown> = async () => []) {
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
    credentialScopes: ['automations:write'],
    now: CREATED_AT,
  });
  const save = vi.fn<AutomationRepositoryPort['save']>(async () => 'saved');
  const automations = automationRepositoryFake({
    findOneById: vi.fn(async () => Some(routine)),
    save,
    insert: vi.fn(async () => undefined),
  });
  const execute = vi.fn((_query: unknown) => mailAccount());
  const queryBus = queryBusFake(execute);
  const handler = new SaveBotRoutineCommandHandler(
    automations,
    new AutomationPlanFactory(
      projectLookupFake(),
      repositoryAccessFake(),
      hostAccessFake(),
      queryBus,
    ),
    new BotRoutineResolver(automations),
    new FakeClock(Time.fromDate(NOW)),
  );
  const saveWith = (
    changes: SaveBotRoutineCommand['changes'],
    scopes: SaveBotRoutineCommand['credentialScopes'],
    routineId: string | null = routine.id,
  ) =>
    handler.execute(
      new SaveBotRoutineCommand({
        scope: emptyScope(testId('owner-1'), testId('org-1')),
        botId: testId('bot-1'),
        routineId,
        changes,
        credentialScopes: scopes,
      }),
    );
  return { routine, automations, save, saveWith, execute };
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

  // What breaks this: a schedule or a pause worked out from any instant but the save's.
  it('works out the next run, and dates a pause, from the instant of the save', async () => {
    const { routine, automations, saveWith } = setup();
    const at = (hour: number) => ({
      triggers: [
        {
          source: 'schedule' as const,
          frequency: 'daily' as const,
          hour,
          minute: 0,
          timezone: 'UTC',
        },
      ],
    });
    await saveWith(at(11), null);
    expect(routine.nextRunAt()).toEqual(new Date('2026-12-30T11:00:00.000Z'));
    await saveWith({ enabled: false }, null);
    expect(routine).toMatchObject({ pausedAt: NOW, updatedAt: NOW });
    await saveWith({ enabled: true }, null);
    expect(routine.nextRunAt()).toEqual(new Date('2026-12-30T11:00:00.000Z'));

    await saveWith({ name: 'Evening digest', prompt: 'List them.', ...at(9) }, null, null);
    const created = automations.insert.mock.calls[0]?.[0];
    expect(created?.createdAt).toEqual(NOW);
    expect(created?.nextRunAt()).toEqual(new Date('2026-12-31T09:00:00.000Z'));
  });

  describe('a routine watching Gmail accounts', () => {
    const HELD = '0d9f6a4e-0000-4000-8000-00000000000a';
    const OTHER = '0d9f6a4e-0000-4000-8000-00000000000b';
    const gmail = (...connectionIds: string[]) => ({
      triggers: connectionIds.map((connectionId) => ({
        source: 'gmail' as const,
        event: 'mail_received' as const,
        connectionId,
        query: null,
        track: null,
      })),
    });

    // Regression: an id in capitals was saved as typed, and the mail read, which
    // names the account in small letters, never fired it.
    it('reads the accounts once for all its triggers, and stores an id typed in capitals as the mail read names it', async () => {
      const { routine, save, saveWith, execute } = setup(async () => [
        { connection: { id: HELD, isActive: true } },
        { connection: { id: OTHER, isActive: true } },
      ]);
      await saveWith(gmail(HELD.toUpperCase(), OTHER), null);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(execute.mock.calls[0][0]).toMatchObject({ scope: { userId: 'owner-1' } });
      expect(save).toHaveBeenCalledTimes(1);
      expect(routine.triggers.flatMap(subjectsOf).map(({ subjectRef }) => subjectRef)).toEqual([
        HELD,
        OTHER,
      ]);
    });

    it('refuses an account the owner does not hold, or one disconnected, and saves nothing', async () => {
      for (const own of [
        [{ connection: { id: HELD, isActive: true } }],
        [
          { connection: { id: HELD, isActive: true } },
          { connection: { id: OTHER, isActive: false } },
        ],
      ]) {
        const { save, saveWith } = setup(async () => own);
        await expect(saveWith(gmail(HELD, OTHER), null)).rejects.toMatchObject({
          code: 'AUTOMATIONS_009',
          detail: expect.stringContaining(OTHER),
        });
        expect(save).not.toHaveBeenCalled();
      }
    });

    it('lets a failed read surface as itself, not as AUTOMATIONS_009', async () => {
      const { save, saveWith } = setup(async () => {
        throw new Error('the database went away');
      });
      await expect(saveWith(gmail(HELD), null)).rejects.toThrow('the database went away');
      expect(save).not.toHaveBeenCalled();
    });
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

  describe('resuming a routine on Slack channels', () => {
    function slackRoutine(account: string) {
      const routine = AutomationEntity.createRoutine({
        organizationId: testId('org-1'),
        ownerUserId: testId('owner-1'),
        botId: testId('bot-1'),
        name: 'Watch #alerts',
        prompt: 'Look at each alert.',
        triggers: [
          triggerFromInput(
            {
              source: 'slack',
              event: 'channel_message',
              channels: ['C0ALERTS'],
              author: null,
              threadReplies: false,
            },
            0,
            account,
          ),
        ],
        active: true,
        credentialScopes: ['automations:write'],
        now: CREATED_AT,
      });
      routine.pause('slack_access_lost', new Date());
      return routine;
    }

    function resumeWith(routine: AutomationEntity, check: () => Promise<unknown>) {
      const save = vi.fn<AutomationRepositoryPort['save']>(async () => 'saved');
      const automations = automationRepositoryFake({
        findOneById: vi.fn(async () => Some(routine)),
        save,
      });
      const execute = vi.fn((_query: unknown) => check());
      const handler = new SaveBotRoutineCommandHandler(
        automations,
        new AutomationPlanFactory(
          projectLookupFake(),
          repositoryAccessFake(),
          hostAccessFake(),
          queryBusFake(execute),
        ),
        new BotRoutineResolver(automations),
        new FakeClock(Time.fromDate(NOW)),
      );
      const resume = () =>
        handler.execute(
          new SaveBotRoutineCommand({
            scope: emptyScope(testId('owner-1'), testId('org-1')),
            botId: testId('bot-1'),
            routineId: routine.id,
            changes: { enabled: true },
            credentialScopes: null,
          }),
        );
      return { resume, save, execute };
    }

    // What breaks this: the app disconnected and connected again is a new
    // app; a routine resumed on the old one shows as on and never runs.
    it('moves the routine to the bot’s app as it is now, and resumes it', async () => {
      const routine = slackRoutine('acct-old');
      const { resume, save, execute } = resumeWith(routine, async () => ({
        accountId: 'acct-new',
        channels: [{ channel: 'C0ALERTS', name: 'alerts', access: 'readable' }],
      }));
      await resume();
      expect(execute.mock.calls[0][0]).toMatchObject({ botId: 'bot-1', channels: ['C0ALERTS'] });
      expect(routine.isPaused).toBe(false);
      expect(routine.triggers[0]).toMatchObject({ config: { accountId: 'acct-new' } });
      expect(save).toHaveBeenCalledTimes(1);
      // Moving it is not an edit of what it runs: the scopes stay.
      expect(routine.target).toMatchObject({ credentialScopes: ['automations:write'] });
    });

    it('refuses to resume while the app still cannot read a channel, and saves nothing', async () => {
      const routine = slackRoutine('acct-1');
      const { resume, save } = resumeWith(routine, async () => ({
        accountId: 'acct-1',
        channels: [{ channel: 'C0ALERTS', name: 'alerts', access: 'not_in_channel' }],
      }));
      await expect(resume()).rejects.toMatchObject({ code: 'AUTOMATIONS_016' });
      expect(routine.pausedReason).toBe('slack_access_lost');
      expect(save).not.toHaveBeenCalled();
    });
  });
});
