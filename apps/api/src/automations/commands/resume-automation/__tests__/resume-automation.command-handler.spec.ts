import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { repositoryAccessFake } from '../../../../github/__tests__/github-ports.spec-support';
import { hostAccessFake } from '../../../../hosts/__tests__/hosts-ports.spec-support';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { automationRepositoryFake } from '../../../__tests__/automations-ports.spec-support';
import { AutomationPlanFactory } from '../../../application/automation-plan.factory';
import type { AutomationRepositoryPort } from '../../../database/automation.repository.port';
import { AutomationEntity } from '../../../domain/automation.entity';
import { triggerFromInput } from '../../../domain/triggers/trigger-config.policy';
import { ResumeAutomationCommand } from '../resume-automation.command';
import { ResumeAutomationCommandHandler } from '../resume-automation.command-handler';

const PAUSED_AT = new Date('2026-12-01T10:00:00Z');
const NOW = new Date('2026-12-30T10:00:00Z');

/**
 * Resuming from the automations API: a routine watching Slack channels
 * resumes only while its bot's app can read them, and on that app. What breaks
 * this: a routine whose app was disconnected and connected again resumed on
 * the old app, on and deaf; or one resumed on a channel the app left. A routine
 * with no Slack trigger asks Slack nothing. Synthetic data.
 */
function routine(trigger: Parameters<typeof triggerFromInput>[0]) {
  const automation = AutomationEntity.createRoutine({
    organizationId: testId('org-1'),
    ownerUserId: testId('owner-1'),
    botId: testId('bot-1'),
    name: 'Watch',
    prompt: 'Look.',
    triggers: [triggerFromInput(trigger, 0, 'acct-old')],
    active: true,
    credentialScopes: null,
    now: PAUSED_AT,
  });
  automation.pause('slack_access_lost', PAUSED_AT);
  return automation;
}

function setup(automation: AutomationEntity, check: () => Promise<unknown>) {
  const save = vi.fn<AutomationRepositoryPort['save']>(async () => 'saved');
  const automations = automationRepositoryFake({
    findOneById: vi.fn(async () => Some(automation)),
    save,
  });
  const execute = vi.fn(check);
  const handler = new ResumeAutomationCommandHandler(
    automations,
    new AutomationPlanFactory(
      projectLookupFake(),
      repositoryAccessFake(),
      hostAccessFake(),
      queryBusFake(execute),
    ),
    new FakeClock(Time.fromDate(NOW)),
  );
  const resume = () =>
    handler.execute(
      new ResumeAutomationCommand({
        scope: emptyScope(testId('owner-1'), testId('org-1')),
        automationId: automation.id,
      }),
    );
  return { resume, save, execute };
}

const slack = {
  source: 'slack' as const,
  event: 'channel_message' as const,
  channels: ['C0ALERTS'],
  author: null,
  threadReplies: false,
};

describe('ResumeAutomationCommandHandler', () => {
  it('moves a Slack routine to its bot’s app as it is now, and resumes it', async () => {
    const automation = routine(slack);
    const { resume, save } = setup(automation, async () => ({
      accountId: 'acct-new',
      channels: [{ channel: 'C0ALERTS', name: 'alerts', access: 'readable' }],
    }));
    await resume();
    expect(automation.isPaused).toBe(false);
    expect(automation.triggers[0]).toMatchObject({ config: { accountId: 'acct-new' } });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('keeps a Slack routine paused, with AUTOMATIONS_016, while its app is gone', async () => {
    const automation = routine(slack);
    const { resume, save } = setup(automation, async () => ({
      accountId: null,
      channels: [{ channel: 'C0ALERTS', name: null, access: 'no_app' }],
    }));
    await expect(resume()).rejects.toMatchObject({ code: 'AUTOMATIONS_016' });
    expect(automation.isPaused).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('asks Slack nothing for a routine with no Slack trigger', async () => {
    const automation = routine({
      source: 'schedule',
      frequency: 'daily',
      hour: 9,
      minute: 0,
      timezone: 'UTC',
    });
    const { resume, execute } = setup(automation, async () => {
      throw new Error('asked Slack');
    });
    await resume();
    expect(automation).toMatchObject({ isPaused: false, updatedAt: NOW });
    expect(automation.nextRunAt()).toEqual(new Date('2026-12-31T09:00:00.000Z'));
    expect(execute).not.toHaveBeenCalled();
  });
});
