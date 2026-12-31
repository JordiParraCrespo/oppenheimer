/**
 * Every end, pause and continuation of a goal. What breaks this: an end or a
 * pause that leaves the goal's continuation waiting, so the bot carries on with
 * work it, or its owner, just stopped; an end said twice; a resume that queues
 * the turn without its line, or claims a goal that is running; a continuation
 * run as someone the workspace no longer has.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  botGoalRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { botOf } from '../../__tests__/bot-entities.spec-support';
import {
  botModelAccessResolverFake,
  botOwnerScopeResolverFake,
} from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import type { BotGoalRepositoryPort } from '../../database/bot-goal.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { BotGoalEntity } from '../../domain/follow-ups/bot-goal.entity';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { BotGoalResolver } from '../follow-ups/bot-goal.resolver';

function open(): BotGoalEntity {
  return BotGoalEntity.set({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    originTurnId: 'turn-0',
    objective: 'Triage the bugs',
    tokenBudget: null,
    credentialScopes: ['bots:read'],
    timeZone: 'Europe/Madrid',
  });
}

function setup(options: { ended?: boolean; owner?: boolean } = {}) {
  const waiting = BotTurnEntity.queue({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    requestedByUserId: testId('owner-1'),
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    effort: null,
    origin: 'goal',
    sourceKey: 'goal:goal-1:2',
  });
  const goals = {
    end: vi.fn<BotGoalRepositoryPort['end']>(async () => options.ended ?? true),
    pause: vi.fn<BotGoalRepositoryPort['pause']>(async () => options.ended !== true),
  } satisfies Partial<BotGoalRepositoryPort>;
  const turns = {
    findQueuedBySourcePrefix: vi.fn<BotTurnRepositoryPort['findQueuedBySourcePrefix']>(async () => [
      waiting,
    ]),
    finish: vi.fn<BotTurnRepositoryPort['finish']>(async () => true),
    enqueueContinuation: vi.fn<BotTurnRepositoryPort['enqueueContinuation']>(
      async () => 'staged' as const,
    ),
  } satisfies Partial<BotTurnRepositoryPort>;
  const stream = { publish: vi.fn<BotStreamPort['publish']>(async () => undefined) };
  const resolver = new BotGoalResolver(
    botGoalRepositoryFake(goals),
    botTurnRepositoryFake(turns),
    botStreamFake(stream),
    botModelAccessResolverFake({ findBot: async () => botOf({ provider: 'glm' }) }),
    botOwnerScopeResolverFake({
      resolve: async () =>
        options.owner === false ? null : emptyScope(testId('owner-1'), testId('org-1')),
    }),
    CALL_CLOCK,
  );
  return { goals, turns, stream, waiting, resolver };
}

describe('BotGoalResolver', () => {
  it('ends a goal with its line and cancels the continuation it left waiting', async () => {
    const goal = open();
    const { goals, turns, stream, waiting, resolver } = setup();
    expect(await resolver.end(goal, { activity: 'cleared', reason: null }, 'c-1')).toBe(true);

    expect(goals.end.mock.calls[0][1]).toBe('cleared');
    expect(goals.end.mock.calls[0][2]?.event).toMatchObject({ kind: 'goal', activity: 'cleared' });
    expect(turns.findQueuedBySourcePrefix).toHaveBeenCalledWith(
      'org-1',
      'bot-1',
      `goal:${goal.id}:`,
    );
    expect(waiting).toMatchObject({ status: 'cancelled', endedAt: CALL_AT });
    expect(turns.finish).toHaveBeenCalledWith(waiting, 'c-1');
    expect(stream.publish).toHaveBeenCalledWith('bot-1', {
      type: 'turn',
      turnId: waiting.id,
      status: 'cancelled',
    });
  });

  it('writes no line when the call that ended it is the record, keeps it as met, and still cancels what waits', async () => {
    const { goals, turns, resolver } = setup();
    await resolver.end(open(), null, null);
    expect(goals.end.mock.calls[0][1]).toBe('met');
    expect(goals.end.mock.calls[0][2]).toBeNull();
    expect(turns.finish).toHaveBeenCalled();
  });

  it('does nothing more for a goal that had already ended', async () => {
    const { turns, stream, resolver } = setup({ ended: false });
    expect(await resolver.end(open(), { activity: 'cleared', reason: null }, null)).toBe(false);
    expect(turns.findQueuedBySourcePrefix).not.toHaveBeenCalled();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('continues as the owner on the bot’s engine with the goal’s reach, or not at all without one', async () => {
    expect(await setup().resolver.continuationProps(open())).toMatchObject({
      requestedByUserId: 'owner-1',
      provider: 'glm',
      credentialScopes: ['bots:read'],
      timeZone: 'Europe/Madrid',
    });
    expect(await setup({ owner: false }).resolver.continuationProps(open())).toBeNull();
  });

  it('pauses a goal with its line, and cancels the continuation it left waiting', async () => {
    const goal = open();
    const { goals, waiting, resolver } = setup();
    expect(await resolver.pause(goal, 'no_progress', null)).toBe(true);
    expect(goal.paused).toMatchObject({ reason: 'no_progress', at: CALL_AT });
    expect(goals.pause.mock.calls[0][1].event).toMatchObject({ activity: 'paused' });
    expect(waiting).toMatchObject({ status: 'cancelled', endedAt: CALL_AT });
  });

  it('resumes with the owner’s line written beside the claim, then the queued turn', async () => {
    const goal = open();
    goal.pause('failed', null, new Date());
    goal.resume();
    const { turns, stream, resolver } = setup();
    const props = await resolver.continuationProps(goal);
    if (!props) throw new Error('no props');
    expect(await resolver.queueContinuation(goal, props, null, false, 'c-1', true)).toBe(true);
    const [, opening, , claimed, line] = turns.enqueueContinuation.mock.calls[0];
    expect(opening.event).toMatchObject({ activity: 'continued', step: 1 });
    expect(claimed).toBe(goal);
    expect(line?.event).toMatchObject({ activity: 'resumed' });
    expect(stream.publish).toHaveBeenCalledWith('bot-1', {
      type: 'message',
      turnId: null,
      messageId: line?.id,
    });
  });
});
