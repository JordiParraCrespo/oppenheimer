/**
 * A bot following a project's tasks, up to the cap. What breaks this: a watch
 * the write found no room for told to the bot as stored, or the write not
 * handed the cap it counts against.
 */
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { ProjectErrors } from '../../../../../projects/domain/projects.errors';
import { TaskErrors } from '../../../../../tasks/domain/tasks.errors';
import { FindMilestoneQuery } from '../../../../../tasks/queries/find-milestone/find-milestone.query';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSubscriptionRepositoryFake } from '../../__tests__/work-ports.spec-support';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import { BOT_SUBSCRIPTIONS_PER_BOT } from '../../domain/subscriptions/bot-subscription.policy';
import { BotPlanWatchResolver } from '../projects/bot-plan-watch.resolver';

const MILESTONE = '22222222-2222-4222-8222-222222222222';
const PROJECT = '11111111-1111-4111-8111-111111111111';

function setup(subscribe: BotSubscriptionRepositoryPort['subscribe']) {
  const subscriptions = botSubscriptionRepositoryFake({ subscribe });
  const resolver = new BotPlanWatchResolver(
    subscriptions,
    queryBusFake(async () => ({ name: 'Web' })),
  );
  const watch = () =>
    resolver.watch(
      {
        owner: emptyScope(testId('owner-1'), testId('org-1')),
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        conversationId: 'bot-1',
        turnId: 'turn-1',
        homeHostId: null,
        timeZone: 'UTC',
        permission: 'auto',
        budget: new BotTurnBudget(),
        clock: CALL_CLOCK,
        credentialScopes: null,
      },
      { scope: 'project', id: PROJECT, taskEvents: ['completed'] },
      'ship it',
    );
  return { subscriptions, watch };
}

describe('BotPlanWatchResolver', () => {
  it('stores the watch under the cap, with the name its owner reads', async () => {
    const { subscriptions, watch } = setup(async (subscription) => subscription);
    expect(await watch()).toMatchObject({
      name: 'Web',
      subscription: { plan: { scope: 'project', id: PROJECT, taskEvents: ['completed'] } },
    });
    expect(subscriptions.subscribe).toHaveBeenCalledWith(
      expect.any(BotSubscriptionEntity),
      BOT_SUBSCRIPTIONS_PER_BOT,
    );
  });

  it('refuses, naming the cap, when the write finds no room', async () => {
    const { watch } = setup(async () => 'full');
    await expect(watch()).rejects.toThrow(String(BOT_SUBSCRIPTIONS_PER_BOT));
  });

  // What breaks these: a milestone looked up as a project, so its watch is
  // refused, or one that is gone keeping its subscription.
  describe('a milestone’s name', () => {
    const owner = emptyScope(testId('owner-1'), testId('org-1'));
    const nameOf = (query: (asked: unknown) => Promise<unknown>) =>
      new BotPlanWatchResolver(botSubscriptionRepositoryFake({}), queryBusFake(query)).nameOf(
        owner,
        'milestone',
        MILESTONE,
      );

    it('is read from the milestone, as the owner', async () => {
      const query = vi.fn(async (_asked: unknown) => ({ milestone: { name: 'Beta' } }));
      expect(await nameOf(query)).toBe('Beta');
      const [asked] = query.mock.calls[0];
      expect(asked).toBeInstanceOf(FindMilestoneQuery);
      expect(asked).toMatchObject({ scope: owner, milestoneId: MILESTONE });
    });

    it('is null when the milestone is gone, and any other failure throws', async () => {
      const failing = (error: Error) =>
        nameOf(async () => {
          throw error;
        });
      expect(await failing(new AppError(TaskErrors.MILESTONE_NOT_FOUND))).toBeNull();
      await expect(failing(new AppError(ProjectErrors.NOT_FOUND))).rejects.toMatchObject({
        code: 'PROJECTS_001',
      });
    });
  });
});
