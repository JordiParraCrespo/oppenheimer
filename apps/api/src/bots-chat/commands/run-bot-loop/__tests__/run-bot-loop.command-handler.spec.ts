import { Duration, Time } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
/**
 * A loop's run came due. What breaks this: a job
 * for a run that was already queued, or moved by the bot, queuing a second
 * one; an expired loop running once more instead of ending; a run queued for
 * an owner who left the workspace; a run queued with the wrong key or apart
 * from the loop's next run (the repository claims both at once:
 * `enqueueLoopRun`). Whether a busy bot skips is the repository's, under its
 * lock (the integration suite).
 */

import { Option } from 'oxide.ts';
import {
  botLoopRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botLoopResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import type { BotLoopRepositoryPort } from '../../../database/bot-loop.repository.port';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { BotLoopEntity } from '../../../domain/follow-ups/bot-loop.entity';
import { loopSourceKey } from '../../../domain/follow-ups/bot-loop.policy';
import { RunBotLoopCommand } from '../run-bot-loop.command';
import { RunBotLoopCommandHandler } from '../run-bot-loop.command-handler';

const PROPS = {
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('bot-1'),
  requestedByUserId: testId<UserId>('owner-1'),
  provider: 'anthropic' as const,
  model: 'claude-sonnet-5-5',
  effort: null,
  timeZone: 'Europe/Madrid',
  credentialScopes: ['bots:read' as const],
};

function loop(
  nextRunAt: Date,
  expiresAt = Time.fromDate(CALL_AT).add(Duration.days(1)).toDate(),
): BotLoopEntity {
  return BotLoopEntity.create({
    id: 'loop-1',
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      originTurnId: 'turn-0',
      prompt: 'check the deploy',
      intervalMinutes: 5,
      runs: 0,
      nextRunAt,
      expiresAt,
      credentialScopes: ['bots:read'],
      timeZone: 'Europe/Madrid',
    },
  });
}

function setup(stored: BotLoopEntity | null, owned = true) {
  const loops = {
    findForRun: vi.fn(async () => Option(stored)),
  } satisfies Partial<BotLoopRepositoryPort>;
  const turns = {
    enqueueLoopRun: vi.fn<BotTurnRepositoryPort['enqueueLoopRun']>(async () => 'staged'),
  };
  const stream = { publish: vi.fn(async () => undefined) };
  const loopsOf = {
    end: vi.fn(async () => true),
    runProps: vi.fn(async () => (owned ? PROPS : null)),
  };
  const handler = new RunBotLoopCommandHandler(
    botLoopRepositoryFake(loops),
    botTurnRepositoryFake(turns),
    botStreamFake(stream),
    botLoopResolverFake(loopsOf),
    CALL_CLOCK,
  );
  return { handler, turns, stream, loopsOf };
}

const due = (at: Date, run = 1) =>
  new RunBotLoopCommand({ loopId: 'loop-1', run, at, metadata: { correlationId: 'c-1' } });

describe('RunBotLoopCommandHandler', () => {
  it('queues the run as the owner, keyed by the loop and its count, with the next one due an interval on', async () => {
    const at = Time.fromDate(CALL_AT).subtract(Duration.seconds(1)).toDate();
    const { handler, turns, stream } = setup(loop(at));
    await handler.execute(due(at));
    const [turn, opening, , , times] = vi.mocked(turns.enqueueLoopRun).mock.calls[0];
    expect(turn).toMatchObject({
      origin: 'loop',
      sourceKey: loopSourceKey('loop-1', 1),
      requestedByUserId: 'owner-1',
      credentialScopes: ['bots:read'],
    });
    expect(opening.event).toMatchObject({ kind: 'loop', activity: 'ran', run: 2 });
    expect(times.next?.getTime()).toBe(
      Time.fromDate(at).add(Duration.minutes(5)).toEpochMilliseconds(),
    );
    expect(stream.publish).toHaveBeenCalledWith('bot-1', expect.objectContaining({ type: 'turn' }));
  });

  it('does nothing for a job that is not the next run any more, nor for a loop gone', async () => {
    const at = Time.fromDate(CALL_AT).subtract(Duration.seconds(1)).toDate();
    const moved = setup(loop(Time.fromDate(at).add(Duration.minutes(1)).toDate()));
    await moved.handler.execute(due(at));
    await moved.handler.execute(due(at, 2));
    const gone = setup(null);
    await gone.handler.execute(due(at));
    expect(moved.turns.enqueueLoopRun).not.toHaveBeenCalled();
    expect(gone.turns.enqueueLoopRun).not.toHaveBeenCalled();
    expect(moved.loopsOf.end).not.toHaveBeenCalled();
  });

  it('ends an expired loop with its line instead of running it', async () => {
    const at = Time.fromDate(CALL_AT).subtract(Duration.seconds(1)).toDate();
    const { handler, turns, loopsOf } = setup(loop(at, at));
    await handler.execute(due(at));
    expect(loopsOf.end).toHaveBeenCalledWith(
      expect.anything(),
      { activity: 'expired', reason: null },
      'c-1',
    );
    expect(turns.enqueueLoopRun).not.toHaveBeenCalled();
  });

  it('stops the loop of an owner who can no longer act in the workspace', async () => {
    const at = Time.fromDate(CALL_AT).subtract(Duration.seconds(1)).toDate();
    const { handler, turns, loopsOf } = setup(loop(at), false);
    await handler.execute(due(at));
    expect(loopsOf.end).toHaveBeenCalledWith(
      expect.anything(),
      { activity: 'stopped', reason: 'access_lost' },
      'c-1',
    );
    expect(turns.enqueueLoopRun).not.toHaveBeenCalled();
  });
});
