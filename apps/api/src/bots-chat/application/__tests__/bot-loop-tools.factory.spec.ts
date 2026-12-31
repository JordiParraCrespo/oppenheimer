/** A bot pacing its own loop, and the runs a loop leaves waiting when it ends. */

import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  botLoopRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import {
  botModelAccessResolverFake,
  botOwnerScopeResolverFake,
} from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { BotLoopEntity } from '../../domain/follow-ups/bot-loop.entity';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import { BotLoopResolver } from '../follow-ups/bot-loop.resolver';
import { BotLoopToolsFactory } from '../follow-ups/bot-loop-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

function run(sourceKey: string | null = null) {
  return BotTurnEntity.queue({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    requestedByUserId: testId('owner-1'),
    provider: 'glm',
    model: 'glm-5',
    effort: null,
    ...(sourceKey && { origin: 'loop' as const, sourceKey }),
  });
}

function loopSetBy(turn: BotTurnEntity, intervalMinutes: number | null) {
  return BotLoopEntity.set(
    {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      originTurnId: turn.id,
      prompt: 'watch PR 42',
      intervalMinutes,
      credentialScopes: null,
      timeZone: null,
    },
    CALL_AT,
  );
}

function schedule(intervalMinutes: number | null) {
  const turn = run();
  const loop = loopSetBy(turn, intervalMinutes);
  const loops = botLoopRepositoryFake({
    findForBot: async () => Some(loop),
    schedule: async () => true,
  });
  const turns = botTurnRepositoryFake({ findForRun: async () => Some(turn) });
  const factory = new BotLoopToolsFactory(
    loops,
    turns,
    new BotLoopResolver(
      loops,
      turns,
      botStreamFake(),
      botModelAccessResolverFake(),
      botOwnerScopeResolverFake(),
      CALL_CLOCK,
    ),
    CALL_CLOCK,
  );
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: turn.id,
    homeHostId: null,
    timeZone: 'UTC',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals: { request: vi.fn() },
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };
  const tool = factory.definitions().find((each) => each.name === 'schedule_loop');
  if (!tool) throw new Error('no schedule_loop');
  const call = () =>
    tool.bind(context).run({ minutes: 20 }, { signal: new AbortController().signal });
  return { loop, loops, call };
}

describe('schedule_loop', () => {
  // What breaks this: a loop that runs at once, or a time told to the person that is not the one kept.
  it('sets a self-paced loop’s next run the minutes asked from now, and says when', async () => {
    const { loop, loops, call } = schedule(null);
    const at = CALL_CLOCK.now().add(Duration.minutes(20)).toDate();
    const result = await call();
    expect(loops.schedule).toHaveBeenCalledWith(loop, at, null);
    expect(result.content).toContain(at.toISOString());
  });

  it('leaves a loop with an interval to it', async () => {
    const { loops, call } = schedule(5);
    await call();
    expect(loops.schedule).not.toHaveBeenCalled();
  });
});

describe('BotLoopResolver', () => {
  it('cancels every run an ended loop left waiting, at one instant', async () => {
    const loop = loopSetBy(run(), 5);
    const clock = new FakeClock(CALL_CLOCK.now());
    const waiting = [run(`loop:${loop.id}:1`), run(`loop:${loop.id}:2`)];
    const turns = botTurnRepositoryFake({
      findQueuedBySourcePrefix: async () => waiting,
      finish: async () => {
        clock.advance(Duration.minutes(1));
        return true;
      },
    });
    const stream = botStreamFake({ publish: async () => undefined });
    const resolver = new BotLoopResolver(
      botLoopRepositoryFake(),
      turns,
      stream,
      botModelAccessResolverFake(),
      botOwnerScopeResolverFake(),
      clock,
    );

    await resolver.cancelWaiting(loop, 'c-1');

    for (const turn of waiting) {
      expect(turn).toMatchObject({ status: 'cancelled', endedAt: CALL_AT });
      expect(turns.finish).toHaveBeenCalledWith(turn, 'c-1');
      expect(stream.publish).toHaveBeenCalledWith('bot-1', {
        type: 'turn',
        turnId: turn.id,
        status: 'cancelled',
      });
    }
  });
});
