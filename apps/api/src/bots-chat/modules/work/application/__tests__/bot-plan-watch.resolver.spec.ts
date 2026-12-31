/**
 * A bot following a project's tasks, up to the cap. What breaks this: a watch
 * the write found no room for told to the bot as stored, or the write not
 * handed the cap it counts against.
 */
import { emptyScope } from '@oppenheimer/backend-authz';
import { queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSubscriptionRepositoryFake } from '../../__tests__/work-ports.spec-support';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import { BOT_SUBSCRIPTIONS_PER_BOT } from '../../domain/subscriptions/bot-subscription.policy';
import { BotPlanWatchResolver } from '../projects/bot-plan-watch.resolver';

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
        owner: emptyScope('owner-1', 'org-1'),
        organizationId: 'org-1',
        botId: 'bot-1',
        conversationId: 'bot-1',
        turnId: 'turn-1',
        homeHostId: null,
        timeZone: 'UTC',
        permission: 'auto',
        permissions: NO_PERMISSIONS,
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
});
