import { testId } from '../../../../../../__tests__/ids.spec-support';
/**
 * A change to a task on a project or milestone a bot follows wakes it. What
 * breaks this: the bot woken by its own move; a change delivered twice counted
 * twice; a bot whose owner can no longer read the project woken, or kept
 * subscribed; a session subscription woken by a task. The text the bot reads is
 * `bot-task-wake.policy.spec.ts`.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { BOT_TASK_WAKE_DEFAULT } from '@oppenheimer/shared';
import { Option } from 'oxide.ts';
import { queryBusFake } from '../../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../../__tests__/port-fake.spec-support';
import { storedBot } from '../../../../../../bots/__tests__/stored-bot.spec-support';
import { ProjectErrors } from '../../../../../../projects/domain/projects.errors';
import {
  botFinderFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../../../__tests__/bot-chat-ports.spec-support';
import { botOwnerScopeResolverFake } from '../../../../../__tests__/bots-chat-collaborators.spec-support';
import { BotWakeTurnsResolver } from '../../../../../application/turns/bot-wake-turns.resolver';
import { botSessionWatchResolverFake } from '../../../__tests__/work-collaborators.spec-support';
import { botSubscriptionRepositoryFake } from '../../../__tests__/work-ports.spec-support';
import { BotPlanWatchResolver } from '../../../application/projects/bot-plan-watch.resolver';
import { BotSessionWakeResolver } from '../../../application/sessions/bot-session-wake.resolver';
import { BotSubscriptionSubjectResolver } from '../../../application/subscriptions/bot-subscription-subject.resolver';
import { BotSubscriptionEntity } from '../../../domain/subscriptions/bot-subscription.entity';
import type { TaskActivityFields } from '../../../domain/subscriptions/bot-task-wake.policy';
import { WakeOnTaskActivityCommand } from '../wake-on-task-activity.command';
import { WakeOnTaskActivityCommandHandler } from '../wake-on-task-activity.command-handler';

const owner = emptyScope(testId('owner-1'), testId('org-1'));
const watched = watchUnexpectedCalls();

function following(): BotSubscriptionEntity {
  return BotSubscriptionEntity.subscribeToPlan({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    scope: 'project',
    resourceId: 'project-1',
    taskEvents: BOT_TASK_WAKE_DEFAULT,
    originTurnId: 'turn-0',
    purpose: null,
    credentialScopes: null,
    timeZone: 'UTC',
  });
}

function change(overrides: Partial<TaskActivityFields> = {}): TaskActivityFields {
  return {
    eventId: 'evt-1',
    taskId: testId('task-1'),
    kind: 'completed',
    projectId: testId('project-1'),
    milestoneId: null,
    title: 'Ship the docs',
    from: 'doing',
    to: 'done',
    actor: { type: 'user', userId: testId('owner-1') },
    ...overrides,
  };
}

function setup(
  options: {
    stored?: BotSubscriptionEntity | null;
    outcome?: 'staged' | 'existing' | 'missing';
    projectGone?: boolean;
  } = {},
) {
  const stored = options.stored === undefined ? following() : options.stored;
  const subscriptions = watched(
    botSubscriptionRepositoryFake({
      findForWake: async () => Option(stored),
      countWake: async () => undefined,
      end: async () => true,
    }),
  );
  const turns = watched(
    botTurnRepositoryFake({
      enqueueOnce: async (turn) => ({ outcome: options.outcome ?? 'staged', turnId: turn.id }),
    }),
  );
  const queries = {
    execute: vi.fn(async () => {
      if (options.projectGone) throw new AppError(ProjectErrors.NOT_FOUND);
      return { name: 'Web' };
    }),
  };
  const subjects = new BotSubscriptionSubjectResolver(
    botFinderFake({ findBot: async () => storedBot() }),
    botOwnerScopeResolverFake({ resolve: async () => owner }),
    queryBusFake(queries.execute),
  );
  const handler = new WakeOnTaskActivityCommandHandler(
    subscriptions,
    subjects,
    new BotPlanWatchResolver(subscriptions, queryBusFake(queries.execute)),
    new BotSessionWakeResolver(
      subscriptions,
      new BotWakeTurnsResolver(turns, watched(botStreamFake({ publish: async () => undefined }))),
      botSessionWatchResolverFake({ release: vi.fn(async () => undefined) }),
    ),
  );
  const run = (fields: Partial<TaskActivityFields> = {}) =>
    handler.execute(
      new WakeOnTaskActivityCommand({
        subscriptionId: 'sub-1',
        change: change(fields),
        metadata: { correlationId: 'corr-1' },
      }),
    );
  return { run, subscriptions, turns, stored };
}

describe('WakeOnTaskActivityCommandHandler', () => {
  it('queues one background turn for a followed change and counts the wake', async () => {
    const { run, turns, subscriptions, stored } = setup();
    await run();
    expect(turns.enqueueOnce).toHaveBeenCalledTimes(1);
    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn.sourceKey).toBe(`subscription:${stored?.id}:task:evt-1`);
    expect(opening.content).toContain('project "Web"');
    expect(subscriptions.countWake).toHaveBeenCalledTimes(1);
  });

  it('counts a change delivered again, which queues nothing new, once', async () => {
    const { run, subscriptions } = setup({ outcome: 'existing' });
    await run();
    expect(subscriptions.countWake).not.toHaveBeenCalled();
  });

  it("does not wake the bot for its own move, nor for a change it didn't name", async () => {
    const { run, turns } = setup();
    await run({ actor: { type: 'agent', userId: testId('owner-1'), agentId: 'bot-1' } });
    await run({ kind: 'rescheduled' });
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
  });

  // A subscription ended before its event arrived is nothing to wake for, and no failed job.
  it('is done for a subscription that is gone', async () => {
    const { run, turns, subscriptions } = setup({ stored: null });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).not.toHaveBeenCalled();
  });

  it('ends the subscription once its owner can no longer read the project', async () => {
    const { run, turns, subscriptions } = setup({ projectGone: true });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).toHaveBeenCalledTimes(1);
  });

  it('leaves a session subscription alone', async () => {
    const session = BotSubscriptionEntity.subscribe({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      sessionId: testId('session-1'),
      originTurnId: null,
      purpose: null,
      until: 'closed',
      watchedTurn: null,
      credentialScopes: null,
      timeZone: null,
      known: null,
    });
    const { run, turns, subscriptions } = setup({ stored: session });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).not.toHaveBeenCalled();
  });
});
