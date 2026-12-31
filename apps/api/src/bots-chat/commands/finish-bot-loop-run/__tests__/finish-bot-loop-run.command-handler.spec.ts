import { Duration, Time } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
/**
 * A run of a loop ended. What breaks this: a
 * loop going on after its run was stopped or failed for good; a self-paced
 * loop going on with nobody saying when, or ending over a passing failure;
 * another turn's end touching the loop; an end applied to a loop that moved
 * on after it was read (the end is conditional). The decision table itself is
 * `bot-loop.policy.spec.ts`; this proves the handler acts on it.
 */

import { Option, Some } from 'oxide.ts';
import {
  botLoopRepositoryFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botLoopResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import type { BotLoopRepositoryPort } from '../../../database/bot-loop.repository.port';
import { BotLoopEntity } from '../../../domain/follow-ups/bot-loop.entity';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { FinishBotLoopRunCommand } from '../finish-bot-loop-run.command';
import { FinishBotLoopRunCommandHandler } from '../finish-bot-loop-run.command-handler';

const PROPS = {
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('bot-1'),
  requestedByUserId: testId<UserId>('owner-1'),
  provider: 'anthropic' as const,
  model: 'claude-sonnet-5-5',
  effort: null,
};

function loop(intervalMinutes: number | null, nextRunAt: Date | null): BotLoopEntity {
  return BotLoopEntity.create({
    id: 'loop-1',
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      originTurnId: 'turn-0',
      prompt: 'watch PR 42',
      intervalMinutes,
      runs: 1,
      nextRunAt,
      expiresAt: Time.fromDate(CALL_AT).add(Duration.days(1)).toDate(),
      credentialScopes: null,
      timeZone: null,
    },
  });
}

function run(status: 'completed' | 'failed' | 'cancelled', failure?: 'rate_limit'): BotTurnEntity {
  const turn = BotTurnEntity.queue({ ...PROPS, origin: 'loop', sourceKey: 'loop:loop-1:1' });
  turn.end(
    status,
    CALL_AT,
    status === 'failed' ? { error: 'boom', failure: failure ?? 'other' } : {},
  );
  return turn;
}

function setup(stored: BotLoopEntity | null, turn: BotTurnEntity) {
  const turns = { findForRun: vi.fn(async () => Some(turn)) };
  const loops = {
    findForBot: vi.fn(async () => Option(stored)),
    schedule: vi.fn<BotLoopRepositoryPort['schedule']>(async () => true),
  };
  const loopsOf = { end: vi.fn(async () => true) };
  const handler = new FinishBotLoopRunCommandHandler(
    botTurnRepositoryFake(turns),
    botLoopRepositoryFake(loops),
    botLoopResolverFake(loopsOf),
    CALL_CLOCK,
  );
  return { handler, loops, loopsOf };
}

const finish = (turn: BotTurnEntity) =>
  new FinishBotLoopRunCommand({ turnId: turn.id, metadata: { correlationId: 'c-1' } });

describe('FinishBotLoopRunCommandHandler', () => {
  it('stops the loop when the person stopped its run', async () => {
    const turn = run('cancelled');
    const { handler, loopsOf } = setup(loop(5, CALL_AT), turn);
    await handler.execute(finish(turn));
    expect(loopsOf.end).toHaveBeenCalledWith(
      expect.anything(),
      { activity: 'stopped', reason: 'cancelled' },
      'c-1',
      true,
    );
  });

  it('leaves a fixed loop whose run went as it should to its next run, already staged', async () => {
    const turn = run('completed');
    const { handler, loops, loopsOf } = setup(loop(5, CALL_AT), turn);
    await handler.execute(finish(turn));
    expect(loopsOf.end).not.toHaveBeenCalled();
    expect(loops.schedule).not.toHaveBeenCalled();
  });

  it('ends a self-paced loop whose run did not say when to run next', async () => {
    const turn = run('completed');
    const { handler, loopsOf } = setup(loop(null, null), turn);
    await handler.execute(finish(turn));
    expect(loopsOf.end).toHaveBeenCalledWith(
      expect.anything(),
      { activity: 'ended', reason: null },
      'c-1',
      true,
    );
  });

  it('tries a self-paced run that failed in passing again a minute on', async () => {
    const turn = run('failed', 'rate_limit');
    const { handler, loops, loopsOf } = setup(loop(null, null), turn);
    await handler.execute(finish(turn));
    expect(loopsOf.end).not.toHaveBeenCalled();
    expect(loops.schedule).toHaveBeenCalledWith(
      expect.anything(),
      Time.fromDate(CALL_AT).add(Duration.minutes(1)).toDate(),
      'c-1',
    );
  });

  it('does nothing with no loop', async () => {
    const turn = run('cancelled');
    const { handler, loopsOf } = setup(null, turn);
    await handler.execute(finish(turn));
    expect(loopsOf.end).not.toHaveBeenCalled();
  });
});
