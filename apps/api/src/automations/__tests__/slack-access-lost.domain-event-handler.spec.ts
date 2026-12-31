import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import type {
  SlackChannelAccess,
  SlackChannelsCheck,
} from '../../slack/domain/slack-channel-watch.policy';
import type { CheckSlackChannelsQuery } from '../../slack/queries/check-slack-channels/check-slack-channels.query';
import { SlackAccessLostPausesRoutinesDomainEventHandler } from '../application/event-handlers/slack-access-lost.domain-event-handler';
import { AutomationEntity } from '../domain/automation.entity';
import { triggerFromInput } from '../domain/triggers/trigger-config.policy';
import { automationRepositoryFake } from './automations-ports.spec-support';

/**
 * A bot's Slack app that lost access pauses the routines watching what it
 * can no longer read, with a reason the Routines tab says. What breaks this:
 * Slack sends nothing from a channel the app is out of, so a routine left on
 * looks healthy and silently never runs; or a lost channel pausing routines
 * that watch other channels, another app's, or a schedule. The event is delivered
 * at least once and can be minutes late, so a delivery that finds the app reading a
 * channel again must not pause what the owner reconnected and resumed. Synthetic data.
 */
const now = new Date('2026-11-29T10:00:00Z');
const APP = 'acct-1';

function routine(name: string, trigger: Parameters<typeof triggerFromInput>[0], account = APP) {
  return AutomationEntity.createRoutine({
    organizationId: testId('org-1'),
    ownerUserId: testId('owner-1'),
    botId: testId('bot-1'),
    name,
    prompt: 'Look at it.',
    triggers: [triggerFromInput(trigger, 0, account)],
    active: true,
    credentialScopes: null,
    now,
  });
}

const slack = (channels: string[]) => ({
  source: 'slack' as const,
  event: 'channel_message' as const,
  channels,
  author: null,
  threadReplies: false,
});

/** Slack as it is now: the bot's app, and what it reads. Nothing, unless a test says so. */
interface SlackNow {
  app?: string | null;
  access?: Record<string, SlackChannelAccess>;
  down?: boolean;
}

function setup(
  routines: AutomationEntity[],
  { app = APP, access = {}, down = false }: SlackNow = {},
) {
  const saveForSystem = vi.fn(async () => undefined);
  const automations = automationRepositoryFake({
    findRoutinesOfBotForSystem: vi.fn(async () => routines),
    saveForSystem,
  });
  const queryBus = queryBusFake(async (query): Promise<SlackChannelsCheck> => {
    if (down) throw new Error('Slack is down');
    const { channels } = query as CheckSlackChannelsQuery;
    return {
      accountId: app,
      channels: channels.map((channel) => ({
        channel,
        name: null,
        access: access[channel] ?? 'not_in_channel',
      })),
    };
  });
  return {
    handler: new SlackAccessLostPausesRoutinesDomainEventHandler(
      automations,
      queryBus,
      new FakeClock(Time.fromDate(now)),
    ),
    queryBus,
    saveForSystem,
  };
}

const event = (cause: 'revoked' | 'removed' | 'left_channel', channel: string | null) => ({
  aggregateId: APP,
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('bot-1'),
  cause,
  channel,
});

describe('SlackAccessLostPausesRoutinesDomainEventHandler', () => {
  it('pauses only the routines watching the channel the app left, with slack_access_lost', async () => {
    const alerts = routine('alerts', slack(['C0ALERTS', 'C0OPS']));
    const deploys = routine('deploys', slack(['C0DEPLOYS']));
    const daily = routine('daily', {
      source: 'schedule',
      frequency: 'daily',
      hour: 9,
      minute: 0,
      timezone: 'UTC',
    });
    const { handler, saveForSystem } = setup([alerts, deploys, daily]);
    await handler.handle(event('left_channel', 'C0OPS'));
    expect(alerts.isPaused).toBe(true);
    expect(alerts).toMatchObject({ pausedReason: 'slack_access_lost', pausedAt: now });
    expect(deploys.isPaused).toBe(false);
    expect(daily.isPaused).toBe(false);
    expect(saveForSystem).toHaveBeenCalledTimes(1);
  });

  it('pauses every routine on the app’s channels when the app is refused or gone, and none on another app’s', async () => {
    const alerts = routine('alerts', slack(['C0ALERTS']));
    const deploys = routine('deploys', slack(['C0DEPLOYS']));
    const otherApp = routine('other', slack(['C0ALERTS']), 'acct-2');
    const { handler } = setup([alerts, deploys, otherApp]);
    await handler.handle(event('revoked', null));
    expect([alerts.pausedReason, deploys.pausedReason, otherApp.isPaused]).toEqual([
      'slack_access_lost',
      'slack_access_lost',
      false,
    ]);
  });

  it('leaves a routine the person paused with their reason, and saves nothing', async () => {
    const alerts = routine('alerts', slack(['C0ALERTS']));
    alerts.pause('user', now);
    const { handler, saveForSystem } = setup([alerts]);
    await handler.handle(event('removed', null));
    expect(alerts.pausedReason).toBe('user');
    expect(saveForSystem).not.toHaveBeenCalled();
  });

  it('pauses the other routines when one cannot be saved, and still fails', async () => {
    const alerts = routine('alerts', slack(['C0ALERTS']));
    const deploys = routine('deploys', slack(['C0DEPLOYS']));
    const { handler, saveForSystem } = setup([alerts, deploys]);
    saveForSystem.mockRejectedValueOnce(new Error('changed underneath'));

    await expect(handler.handle(event('revoked', null))).rejects.toThrow('changed underneath');
    expect(saveForSystem).toHaveBeenCalledTimes(2);
  });

  it('leaves on, delivered late, what the app reads again, and pauses what it still does not', async () => {
    const alerts = routine('alerts', slack(['C0ALERTS']));
    const both = routine('both', slack(['C0ALERTS', 'C0DEPLOYS']));
    const { handler } = setup([alerts, both], { access: { C0ALERTS: 'readable' } });
    await handler.handle(event('revoked', null));
    expect([alerts.isPaused, both.pausedReason]).toEqual([false, 'slack_access_lost']);
  });

  it('weighs only the channel the app left, whatever else the routine watches', async () => {
    const alerts = routine('alerts', slack(['C0ALERTS', 'C0OPS']));
    const { handler, queryBus } = setup([alerts], { access: { C0OPS: 'readable' } });
    await handler.handle(event('left_channel', 'C0OPS'));
    expect(alerts.isPaused).toBe(false);
    expect(queryBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', botId: 'bot-1', channels: ['C0OPS'] }),
    );
  });

  it.each<[string, SlackNow]>([
    ['the bot has another app now', { app: 'acct-2', access: { C0ALERTS: 'readable' } }],
    ['Slack cannot be asked', { down: true }],
  ])('pauses when %s, since nothing says this app reads the channel', async (_why, slackNow) => {
    const alerts = routine('alerts', slack(['C0ALERTS']));
    const { handler } = setup([alerts], slackNow);
    await handler.handle(event('revoked', null));
    expect(alerts).toMatchObject({ pausedReason: 'slack_access_lost', pausedAt: now });
  });
});
