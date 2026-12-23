import { SlackAccessLostPausesRoutinesDomainEventHandler } from '../application/event-handlers/slack-access-lost.domain-event-handler';
import { AutomationEntity } from '../domain/automation.entity';
import { triggerFromInput } from '../domain/trigger-config.policy';
import { automationRepositoryFake } from './automations-ports.spec-support';

/**
 * A bot's Slack app that lost access pauses the routines watching what it
 * can no longer read, with a reason the Routines tab says. What breaks this:
 * Slack sends nothing from a channel the app is out of, so a routine left on
 * looks healthy and silently never runs; or a lost channel pausing routines
 * that watch other channels, another app's, or a schedule. Synthetic data.
 */
const now = new Date('2026-11-29T10:00:00Z');
const APP = 'acct-1';

function routine(name: string, trigger: Parameters<typeof triggerFromInput>[0], account = APP) {
  return AutomationEntity.createRoutine({
    organizationId: 'org-1',
    ownerUserId: 'owner-1',
    botId: 'bot-1',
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

function setup(routines: AutomationEntity[]) {
  const saveForSystem = vi.fn(async () => undefined);
  const automations = automationRepositoryFake({
    findRoutinesOfBotForSystem: vi.fn(async () => routines),
    saveForSystem,
  });
  return {
    handler: new SlackAccessLostPausesRoutinesDomainEventHandler(automations),
    saveForSystem,
  };
}

const event = (cause: 'revoked' | 'removed' | 'left_channel', channel: string | null) => ({
  aggregateId: APP,
  organizationId: 'org-1',
  botId: 'bot-1',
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
    expect(alerts.pausedReason).toBe('slack_access_lost');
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
});
