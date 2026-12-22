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
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import type { BotEntity } from '../../../../bots/domain/bot.entity';
import { ProjectErrors } from '../../../../projects/domain/projects.errors';
import {
  botStreamFake,
  botSubscriptionRepositoryFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import {
  botModelAccessResolverFake,
  botOwnerScopeResolverFake,
  botSessionWatchResolverFake,
} from '../../../__tests__/bots-chat-collaborators.spec-support';
import { BotPlanWatchResolver } from '../../../application/bot-plan-watch.resolver';
import { BotSessionWakeResolver } from '../../../application/bot-session-wake.resolver';
import { BotSubscriptionSubjectResolver } from '../../../application/bot-subscription-subject.resolver';
import { BotSubscriptionMapper } from '../../../bot-subscription.mapper';
import { BotSubscriptionEntity } from '../../../domain/bot-subscription.entity';
import type { TaskActivityFields } from '../../../domain/bot-task-wake.policy';
import { WakeOnTaskActivityCommand } from '../wake-on-task-activity.command';
import { WakeOnTaskActivityCommandHandler } from '../wake-on-task-activity.command-handler';

const owner = emptyScope('owner-1', 'org-1');
const watched = watchUnexpectedCalls();

function following(): BotSubscriptionEntity {
  return BotSubscriptionEntity.subscribeToPlan({
    organizationId: 'org-1',
    botId: 'bot-1',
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
    taskId: 'task-1',
    kind: 'completed',
    projectId: 'project-1',
    milestoneId: null,
    title: 'Ship the docs',
    from: 'doing',
    to: 'done',
    actor: { type: 'user', userId: 'owner-1' },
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
      findForWake: async () => stored,
      countWake: async () => undefined,
      end: async () => true,
    }),
  );
  const turns = watched(
    botTurnRepositoryFake({
      enqueueOnce: async (turn) => ({ outcome: options.outcome ?? 'staged', turnId: turn.id }),
    }),
  );
  const bot = {
    id: 'bot-1',
    createdByUserId: 'owner-1',
    provider: 'anthropic',
    model: 'm',
    effort: null,
  };
  const queries = {
    execute: vi.fn(async () => {
      if (options.projectGone) throw new AppError(ProjectErrors.NOT_FOUND);
      return { name: 'Web' };
    }),
  };
  const subjects = new BotSubscriptionSubjectResolver(
    botModelAccessResolverFake({ findBot: async () => bot as unknown as BotEntity }),
    botOwnerScopeResolverFake({ resolve: async () => owner }),
    queryBusFake(queries.execute),
  );
  const handler = new WakeOnTaskActivityCommandHandler(
    subscriptions,
    subjects,
    new BotPlanWatchResolver(subscriptions, queryBusFake(queries.execute)),
    new BotSubscriptionMapper(),
    new BotSessionWakeResolver(
      subscriptions,
      turns,
      watched(botStreamFake({ publish: async () => undefined })),
      new BotSubscriptionMapper(),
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
    await run({ actor: { type: 'agent', userId: 'owner-1', agentId: 'bot-1' } });
    await run({ kind: 'rescheduled' });
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
  });

  it('ends the subscription once its owner can no longer read the project', async () => {
    const { run, turns, subscriptions } = setup({ projectGone: true });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).toHaveBeenCalledTimes(1);
  });

  it('leaves a session subscription alone', async () => {
    const session = BotSubscriptionEntity.subscribe({
      organizationId: 'org-1',
      botId: 'bot-1',
      sessionId: 'session-1',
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
