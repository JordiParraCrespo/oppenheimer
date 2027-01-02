import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { CancelBotTurnCommand } from '../cancel-bot-turn.command';
import { CancelBotTurnCommandHandler } from '../cancel-bot-turn.command-handler';

/**
 * Stopping a turn. What breaks this: a queued turn left to run; a running one
 * ended here, under the worker that is still writing it; a turn that ended
 * meanwhile announced to the console as cancelled.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));

function queued(): BotTurnEntity {
  return BotTurnEntity.queue({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    requestedByUserId: testId('owner-1'),
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
  });
}

function setup(turn: BotTurnEntity | null, won = true) {
  const turns = botTurnRepositoryFake({
    findOne: async () => (turn ? Some(turn) : None),
    finish: async () => won,
    requestCancel: async () => true,
  } satisfies Partial<BotTurnRepositoryPort>);
  const stream = botStreamFake({ publish: async () => undefined });
  const handler = new CancelBotTurnCommandHandler(turns, stream, CALL_CLOCK);
  const run = () =>
    handler.execute(
      new CancelBotTurnCommand({ scope, botId: testId('bot-1'), turnId: turn?.id ?? 'turn-1' }),
    );
  return { turns, stream, run };
}

describe('CancelBotTurnCommandHandler', () => {
  it('ends a queued turn as cancelled and says so on the bot’s stream', async () => {
    const turn = queued();
    const { turns, stream, run } = setup(turn);

    expect(await run()).toBe(turn.id);

    expect(turns.findOne).toHaveBeenCalledWith(scope, 'bot-1', turn.id);
    expect(turns.finish.mock.calls[0][0]).toMatchObject({ status: 'cancelled', endedAt: CALL_AT });
    expect(stream.publish).toHaveBeenCalledWith('bot-1', {
      type: 'turn',
      turnId: turn.id,
      status: 'cancelled',
    });
  });

  it('says nothing when a worker started the turn before the write', async () => {
    const { stream, run } = setup(queued(), false);
    await run();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('asks a running turn to stop, and leaves ending it to its worker', async () => {
    const turn = queued();
    turn.start(new Date());
    const { turns, stream, run } = setup(turn);

    await run();

    expect(turns.requestCancel).toHaveBeenCalledWith(turn, CALL_AT);
    expect(turns.finish).not.toHaveBeenCalled();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('leaves a turn that already ended as it is', async () => {
    const turn = queued();
    turn.start(new Date());
    turn.end('completed', new Date());
    const { turns, run } = setup(turn);

    expect(await run()).toBe(turn.id);

    expect(turn.status).toBe('completed');
    expect(turns.finish).not.toHaveBeenCalled();
    expect(turns.requestCancel).not.toHaveBeenCalled();
  });

  it('refuses a turn that is not this bot’s, in the caller’s scope, with BOTS_014', async () => {
    const { turns, run } = setup(null);
    await expect(run()).rejects.toMatchObject({ code: 'BOTS_014' });
    expect(turns.finish).not.toHaveBeenCalled();
  });
});
