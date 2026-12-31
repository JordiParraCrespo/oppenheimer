import { testId } from '../../../__tests__/ids.spec-support';
/**
 * The bot's goal tools. What breaks this: a continuation
 * offered `set_goal`, which would let a goal renew itself forever; a goal
 * that forgets the setting turn's reach, so its continuations reach further
 * than the message that led to them; a goal's own turn ending it on its
 * word without the reviewer; blocked ending a goal the owner could resume;
 * ending or replacing a goal leaving its waiting continuation to run.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, Time } from '@oppenheimer/backend-core';
import { None, Option, Some } from 'oxide.ts';
import { botGoalRepositoryFake } from '../../__tests__/bot-chat-ports.spec-support';
import { botGoalResolverFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import type { BotGoalRepositoryPort } from '../../database/bot-goal.repository.port';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { BotGoalEntity } from '../../domain/follow-ups/bot-goal.entity';
import { type GoalCaller, goalSourceKey } from '../../domain/follow-ups/bot-goal.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import type { BotGoalResolver } from '../follow-ups/bot-goal.resolver';
import { BotGoalToolsFactory } from '../follow-ups/bot-goal-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

function open(objective = 'Triage the bugs'): BotGoalEntity {
  return BotGoalEntity.set({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    originTurnId: 'turn-0',
    objective,
    tokenBudget: null,
    credentialScopes: null,
    timeZone: null,
  });
}

/**
 * The turn that calls the tool, which heard from the person since the goal was
 * asked for or only before: one of a goal's continuations when `continues`
 * names the goal.
 */
function calling(continues: string | null, heard: 'since' | 'before'): GoalCaller {
  const minute = Duration.minutes(heard === 'since' ? 1 : -1);
  return {
    id: 'turn-1',
    sourceKey: continues && goalSourceKey(continues, 1),
    queuedAt: Time.fromDate(CALL_AT).add(minute).toDate(),
    toldAt: null,
    goalAskedAt: CALL_AT,
  };
}

function setup(
  stored: BotGoalEntity | null = null,
  caller: GoalCaller | null = calling(null, 'since'),
) {
  const goals = {
    findCaller: async (_goal, turnId) => (caller?.id === turnId ? Some(caller) : None),
    findForBot: vi.fn<BotGoalRepositoryPort['findForBot']>(async (_organizationId, botId) =>
      botId === 'bot-1' ? Option(stored) : None,
    ),
    pause: vi.fn<BotGoalRepositoryPort['pause']>(async () => true),
    claim: vi.fn<BotGoalRepositoryPort['claim']>(async () => true),
  } satisfies Partial<BotGoalRepositoryPort>;
  const goalsOf = {
    end: vi.fn<BotGoalResolver['end']>(async () => true),
    set: vi.fn<BotGoalResolver['set']>(async () => stored),
    cancelWaiting: vi.fn<BotGoalResolver['cancelWaiting']>(async () => undefined),
  };
  const factory = new BotGoalToolsFactory(
    botGoalRepositoryFake(goals),
    botGoalResolverFake(goalsOf),
    CALL_CLOCK,
  );
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: ['bots:read', 'bots:write'],
    origin: caller?.sourceKey ? 'goal' : 'message',
  };
  const definition = (name: string) => {
    const found = factory.definitions().find((candidate) => candidate.name === name);
    if (!found) throw new Error(`no tool ${name}`);
    return found;
  };
  const call = (name: string, input: unknown) =>
    definition(name).bind(context).run(input, { signal: new AbortController().signal });
  return { goals, goalsOf, definition, call };
}

describe('BotGoalToolsFactory', () => {
  it('sets a goal for the turn that asked, with its reach, no limit and the budget it names', async () => {
    const { goalsOf, call } = setup();
    const result = await call('set_goal', {
      objective: 'Get the release branch green',
      token_budget: 2_000_000,
    });

    expect(goalsOf.set.mock.calls[0][0]).toMatchObject({
      botId: 'bot-1',
      originTurnId: 'turn-1',
      objective: 'Get the release branch green',
      limit: null,
      tokenBudget: 2_000_000,
      continuations: 0,
      credentialScopes: ['bots:read', 'bots:write'],
      timeZone: 'Europe/Madrid',
    });
    expect(JSON.stringify(result)).toContain('Goal set');
  });

  it('is not offered to a continuation, so a goal never renews itself', () => {
    expect(setup().definition('set_goal').notOn).toEqual(['goal']);
    expect(setup().definition('end_goal').notOn).toEqual([]);
  });

  it('sets it through the one set that cancels what the goal it replaces left waiting', async () => {
    const replaced = open();
    const { goalsOf, call } = setup(replaced);
    const result = await call('set_goal', { objective: 'Ship it' });
    expect(goalsOf.set).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).toContain('Triage the bugs');
  });

  // What breaks this: a turn still working from before writing its own goal over
  // the one the person just set, and saying it is set.
  it('says the goal changed when the one there is was set since the turn last heard from the person', async () => {
    const { goalsOf, call } = setup(open());
    goalsOf.set.mockResolvedValue('newer');
    const result = await call('set_goal', { objective: 'Ship it' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('nothing was done');
  });

  it('ends the goal at once from a turn that is not its own, with no line of its own', async () => {
    const goal = open();
    const { goalsOf, call } = setup(goal);
    await call('end_goal', { outcome: 'met', reason: 'The person asked me to stop' });
    expect(goalsOf.end).toHaveBeenCalledWith(goal, null, null);
  });

  it('only claims the goal met from its own turn, for the reviewer to check', async () => {
    const goal = open();
    const { goals, goalsOf, call } = setup(goal, calling(goal.id, 'since'));
    const result = await call('end_goal', { outcome: 'met', reason: 'pnpm test exits 0' });
    expect(goalsOf.end).not.toHaveBeenCalled();
    expect(goal.claim).toBe('pnpm test exits 0');
    expect(goals.claim).toHaveBeenCalledWith(goal);
    expect(JSON.stringify(result)).toContain('reviewer');
  });

  it('pauses a blocked goal with its line, and cancels what waits, rather than ending it', async () => {
    const goal = open();
    const { goals, goalsOf, call } = setup(goal, calling(goal.id, 'since'));
    await call('end_goal', { outcome: 'blocked', reason: 'I need the deploy key' });
    expect(goalsOf.end).not.toHaveBeenCalled();
    expect(goal.paused).toMatchObject({
      reason: 'blocked',
      note: 'I need the deploy key',
      at: CALL_AT,
    });
    expect(goals.pause.mock.calls[0][1].event).toMatchObject({ activity: 'paused' });
    expect(goalsOf.cancelWaiting).toHaveBeenCalledWith(goal, null);
  });

  // What breaks this: the bot saying met after it said blocked in one turn,
  // the claim written on the paused goal.
  it('takes no claim on a paused goal', async () => {
    const goal = open();
    goal.pause('blocked', 'I need the deploy key', new Date());
    const { goals, call } = setup(goal, calling(goal.id, 'since'));
    const result = await call('end_goal', { outcome: 'met', reason: 'pnpm test exits 0' });
    expect(goals.claim).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toContain('paused');
  });

  it('says there is no goal to end when the bot has none', async () => {
    const result = await setup(null).call('end_goal', { outcome: 'met', reason: 'Done' });
    expect(result).toMatchObject({ isError: false, content: 'You have no goal to end.' });
  });

  it('leaves the goal alone for a turn cleared with its chat', async () => {
    const { goalsOf, call } = setup(open(), null);
    const result = await call('end_goal', { outcome: 'met', reason: 'Done' });
    expect(result).toMatchObject({
      isError: false,
      content: expect.stringContaining('Your goal changed meanwhile'),
    });
    expect(goalsOf.end).not.toHaveBeenCalled();
  });

  // What breaks this: a turn of the goal the person just replaced, still
  // working, whose end_goal pauses or ends the goal they set in its place.
  it.each([
    ['a continuation of the goal it replaced', calling('old', 'before')],
    ['the turn that set the goal it replaced', calling(null, 'before')],
  ])('leaves the goal alone for %s', async (_turn, turn) => {
    for (const outcome of ['met', 'blocked']) {
      const goal = open();
      const { goals, goalsOf, call } = setup(goal, turn);
      const result = await call('end_goal', { outcome, reason: 'I need the deploy key' });
      expect(result.content).toContain('Your goal changed meanwhile');
      expect(goal.paused).toBeNull();
      expect(goal.claim).toBeNull();
      for (const write of [goals.pause, goals.claim, goalsOf.end, goalsOf.cancelWaiting]) {
        expect(write).not.toHaveBeenCalled();
      }
    }
  });
});
