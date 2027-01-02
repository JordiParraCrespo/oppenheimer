import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { subscriptionOf } from '../../../../__tests__/bot-entities.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botPlanWatchResolverFake } from '../../__tests__/work-collaborators.spec-support';
import type { BotPlanWatchResolver } from '../projects/bot-plan-watch.resolver';
import { BotPlanWatchToolsFactory } from '../projects/bot-plan-watch-tools.factory';

const ID = '3f1c2b9e-4b7a-4e0f-9d2a-6c8e1f5a7b3d';

const context: BotToolContext = {
  owner: emptyScope(testId('owner-1'), testId('org-1')),
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  conversationId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'UTC',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  budget: new BotTurnBudget(),
  clock: CALL_CLOCK,
  credentialScopes: null,
  approvals: { request: vi.fn() },
};

function setup() {
  const watches = {
    watch: vi.fn<BotPlanWatchResolver['watch']>(async () => ({
      subscription: subscriptionOf({ resourceKind: 'project', resourceId: ID }),
      name: 'Web',
    })),
    unwatch: vi.fn<BotPlanWatchResolver['unwatch']>(async () => true),
  };
  const factory = new BotPlanWatchToolsFactory(botPlanWatchResolverFake(watches));
  const call = (name: string, input: unknown) => {
    const definition = factory.definitions().find((each) => each.name === name);
    if (!definition) throw new Error(`no tool ${name}`);
    return definition.bind(context).run(input, { signal: new AbortController().signal });
  };
  return { watches, call };
}

// What breaks these: one watch tool for two scopes following the wrong one,
// so a milestone's watch wakes the bot for its whole project, or the other
// way round.
describe('BotPlanWatchToolsFactory', () => {
  it('follows a project by default, and a milestone when the scope says so', async () => {
    const { watches, call } = setup();
    await call('plan_watch', { id: ID });
    await call('plan_watch', { scope: 'milestone', id: ID, purpose: 'ship' });
    expect(watches.watch.mock.calls.map(([, target, purpose]) => [target, purpose])).toEqual([
      [{ scope: 'project', id: ID, taskEvents: expect.any(Array) }, null],
      [{ scope: 'milestone', id: ID, taskEvents: expect.any(Array) }, 'ship'],
    ]);
  });

  it('stops following the scope and id it names, and says when it was not followed', async () => {
    const { watches, call } = setup();
    const stopped = await call('plan_unwatch', { scope: 'milestone', id: ID });
    watches.unwatch.mockResolvedValueOnce(false);
    const none = await call('plan_unwatch', { id: ID });
    expect(watches.unwatch.mock.calls.map(([, scope, id]) => [scope, id])).toEqual([
      ['milestone', ID],
      ['project', ID],
    ]);
    expect(stopped.content).toContain(`no longer follow milestone ${ID}`);
    expect(none.content).toContain(`not following project ${ID}`);
  });
});
