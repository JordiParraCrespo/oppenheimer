import { Logger } from '@nestjs/common';
import { AppError, Duration } from '@oppenheimer/backend-core';
import { ArgumentInvalidException, newId } from '@oppenheimer/backend-ddd';
import { None, Some } from 'oxide.ts';
import { BotErrors } from '../../bots/domain/bots.errors';
import { BotTurnClosePolicy } from '../application/turns/bot-turn-close.policy';
import { BotTurnStoreResolver } from '../application/turns/bot-turn-store.resolver';
import { TurnWriteFactory } from '../application/turns/turn-write.factory';
import type { BotTurnRepositoryPort } from '../database/bot-turn.repository.port';
import { BotTurnEntity } from '../domain/turns/bot-turn.entity';
import {
  botMessageRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from './bot-chat-ports.spec-support';
import { botTurnAftermathPolicyFake } from './bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from './call-clock.spec-support';

/**
 * A turn's job against a database that is away. The job runs once, so what breaks
 * this is a turn given up at the first refusal, which keeps the bot's place and
 * leaves every message after it waiting.
 */
function queued(): BotTurnEntity {
  return BotTurnEntity.queue({
    organizationId: newId(),
    botId: newId(),
    requestedByUserId: newId(),
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
  });
}

function started(): BotTurnEntity {
  const turn = queued();
  turn.start(CALL_AT);
  return turn;
}

/** A moment another worker started the turn at. */
const LATER = CALL_CLOCK.now().add(Duration.milliseconds(1)).toDate();

const copyOf = (turn: BotTurnEntity, startedAt = CALL_AT) =>
  BotTurnEntity.create({ id: turn.id, props: { ...turn.getProps(), startedAt } });

const away = async (): Promise<never> => {
  throw Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' });
};
const passing = (time: Duration) => vi.advanceTimersByTimeAsync(time.toMilliseconds());

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('BotTurnClosePolicy', () => {
  function setup(finish: BotTurnRepositoryPort['finish'], stored?: BotTurnEntity) {
    const turn = started();
    turn.end('completed', CALL_AT);
    const heard: string[] = [];
    const turns = {
      finish: vi.fn(finish),
      findForRun: vi.fn(async () => Some(stored ?? copyOf(turn))),
    };
    const stream = botStreamFake({
      forget: async () => void heard.push('forget'),
      publish: async () => void heard.push('turn'),
    });
    const aftermath = botTurnAftermathPolicyFake({
      afterTurn: async () => void heard.push('upkeep'),
    });
    const policy = new BotTurnClosePolicy(
      new BotTurnStoreResolver(botTurnRepositoryFake(turns)),
      stream,
      new TurnWriteFactory(botMessageRepositoryFake(), stream, CALL_CLOCK),
      aftermath,
    );
    return {
      close: () => policy.close(turn, 'correlation'),
      turn,
      turns,
      heard,
      aftermath,
      stream,
    };
  }

  it('ends the turn within seconds of a database that was away for two', async () => {
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    const { close, turn, turns, heard, aftermath, stream } = setup(async () => true);
    turns.finish.mockImplementationOnce(away).mockImplementationOnce(away);
    const closed = close();
    await passing(Duration.seconds(0));
    expect(heard).toEqual(['forget']);
    await passing(Duration.seconds(3));
    await closed;
    expect(heard).toEqual(['forget', 'turn', 'upkeep']);
    expect(turns.finish.mock.calls).toEqual(Array(3).fill([turn, 'correlation']));
    expect(aftermath.afterTurn).toHaveBeenCalledWith(turn, 'correlation');
    expect(stream.forget).toHaveBeenCalledWith(turn.botId, turn.id);
    expect(warned).toHaveBeenCalledTimes(2);
    expect(warned).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: turn.id }),
      expect.anything(),
    );
  });

  it('still ends it after the best part of an hour, and gives up after an hour', async () => {
    const back = setup(async () => true);
    back.turns.finish.mockImplementation(away);
    const closed = back.close();
    await passing(Duration.minutes(55));
    back.turns.finish.mockImplementation(async () => true);
    await passing(Duration.seconds(30));
    await closed;
    expect(back.heard).toContain('turn');

    const gone = setup(away);
    const refused = expect(gone.close()).rejects.toThrow('connection refused');
    await passing(Duration.hours(1));
    await refused;
    expect(gone.heard).toEqual(['forget']);
  });

  // The connection drops as the database commits: its answer is lost, not the end.
  it('says the turn ended when the try that threw had stored it', async () => {
    const { close, turns, heard } = setup(async () => false);
    turns.finish.mockImplementationOnce(away);
    const closed = close();
    await passing(Duration.seconds(1));
    await closed;
    expect(heard).toEqual(['forget', 'turn', 'upkeep']);
  });

  it('says nothing of a turn that another worker ended, on the first try or after one that threw', async () => {
    const first = setup(async () => false);
    await first.close();
    expect(first.heard).toEqual(['forget']);
    expect(first.turns.findForRun).not.toHaveBeenCalled();

    const other = copyOf(first.turn, LATER);
    const second = setup(async () => false, other);
    second.turns.finish.mockImplementationOnce(away);
    const closed = second.close();
    await passing(Duration.seconds(1));
    await closed;
    expect(second.heard).toEqual(['forget']);
  });
});

describe('BotTurnStoreResolver', () => {
  const storeOf = (turns: Partial<BotTurnRepositoryPort>) =>
    new BotTurnStoreResolver(botTurnRepositoryFake(turns));

  it('finds the turn once the database answers', async () => {
    const turn = queued();
    const findForRun = vi.fn(async () => Some(turn)).mockImplementationOnce(away);
    const found = storeOf({ findForRun }).find(turn.id);
    await passing(Duration.seconds(1));
    expect((await found).unwrap()).toBe(turn);
  });

  it.each([
    ['the try that threw had claimed it', 'claimed', (turn: BotTurnEntity) => Some(copyOf(turn))],
    ['another worker had', 'lost', (turn: BotTurnEntity) => Some(copyOf(turn, LATER))],
    ['it is gone', 'lost', () => None],
  ])(
    'answers a claim that found nothing to claim by who holds the turn: %s',
    async (_, answer, stored) => {
      const turn = started();
      const claim = vi.fn(async () => 'lost' as const).mockImplementationOnce(away);
      const claimed = storeOf({ claim, findForRun: async () => stored(turn) }).claim(turn);
      await passing(Duration.seconds(1));
      expect(await claimed).toBe(answer);
      // What the end is conditioned on: read as queued, a claimed turn can never end.
      expect(turn.statusAtLoad).toBe(answer === 'claimed' ? 'running' : 'queued');
    },
  );

  it('still says the bot is busy on a try after one that threw', async () => {
    const turn = started();
    const claim = vi.fn(async () => 'busy' as const).mockImplementationOnce(away);
    const claimed = storeOf({ claim, findForRun: async () => Some(copyOf(turn)) }).claim(turn);
    await passing(Duration.seconds(1));
    expect(await claimed).toBe('busy');
  });

  it('leaves a claim that another worker won first to them, and asks nothing more', async () => {
    expect(await storeOf({ claim: async () => 'lost' }).claim(started())).toBe('lost');
  });

  // What breaks this: a turn that can never be read holding one of the worker's places for an hour.
  it.each([
    ['of the domain', new ArgumentInvalidException('A turn needs a bot')],
    ['of the catalog', new AppError(BotErrors.NOT_FOUND)],
    ['of Postgres', Object.assign(new Error('violates a constraint'), { code: '23503' })],
  ])('gives up at once on a refusal %s', async (_, refusal) => {
    const gaveUp = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    onTestFinished(() => gaveUp.mockRestore());
    const id = newId();
    const findForRun = vi.fn(async (): Promise<never> => {
      throw refusal;
    });
    await expect(storeOf({ findForRun }).find(id)).rejects.toBe(refusal);
    expect(findForRun).toHaveBeenCalledTimes(1);
    expect(gaveUp).toHaveBeenCalledWith(expect.objectContaining({ turnId: id }), expect.anything());
  });
});
