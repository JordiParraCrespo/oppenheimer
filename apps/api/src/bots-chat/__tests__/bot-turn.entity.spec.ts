import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { BOT_TURN_ERROR_MAX, BotTurnEntity } from '../domain/turns/bot-turn.entity';

/**
 * How a turn ends: a failure keeps its words cut to what `bot_turn.error`
 * holds, so storing the end can never fail on its length and leave the turn
 * running; any other ending keeps no error. And how a turn another bot asked
 * for is made: in the `bots` lane, one bot deeper in the asker's chain, with
 * no more reach than the asker's turn, and its answer only for an ask that
 * ended. The column's own limit is the integration suite's.
 */
function running(): BotTurnEntity {
  const turn = BotTurnEntity.queue({
    organizationId: newId(),
    botId: newId(),
    requestedByUserId: newId(),
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
  });
  turn.start(new Date());
  return turn;
}

describe('BotTurnEntity.end', () => {
  it('keeps a failure that fits as it is', () => {
    const turn = running();
    const error = 'x'.repeat(BOT_TURN_ERROR_MAX);
    turn.end('failed', new Date(), { error });
    expect(turn.error).toBe(error);
  });

  it('cuts a longer failure to the column, marking the cut', () => {
    const turn = running();
    turn.end('failed', new Date(), { error: 'x'.repeat(2_001) });
    expect(turn.error).toHaveLength(BOT_TURN_ERROR_MAX);
    expect(turn.error?.endsWith('…')).toBe(true);
  });

  it('never cuts a character in half', () => {
    const turn = running();
    turn.end('failed', new Date(), { error: `${'x'.repeat(BOT_TURN_ERROR_MAX - 2)}😀😀` });
    expect(turn.error).toBe(`${'x'.repeat(BOT_TURN_ERROR_MAX - 2)}…`);
  });

  it('keeps no error when it does not fail', () => {
    const turn = running();
    turn.end('cancelled', new Date(), { error: 'ignored' });
    expect(turn.error).toBeNull();
  });

  // The chat says from the kind whether sending it again helps: a turn whose
  // worker died runs fine when sent again, and only a failed turn has a kind.
  it('keeps the kind of failure only on a failed turn, and marks an abandoned turn interrupted', () => {
    const failed = running();
    failed.end('failed', new Date(), { error: 'quota', failure: 'usage_limit' });
    expect(failed.failure).toBe('usage_limit');

    const cancelled = running();
    cancelled.end('cancelled', new Date(), { failure: 'refused' });
    expect(cancelled.failure).toBeNull();

    const abandoned = running();
    abandoned.abandon(new Date());
    expect(abandoned.failure).toBe('interrupted');
  });
});

describe('BotTurnEntity, between bots', () => {
  const engine = { provider: 'anthropic' as const, model: 'claude-sonnet-5-5', effort: null };

  it('queues a message from a bot in the bots lane, one bot deeper in the chain your message started', () => {
    const yours = running();
    const target = newId<BotId>();
    const asked = BotTurnEntity.queueFromBot(yours, {
      botId: target,
      ...engine,
      replyRequested: true,
    });
    expect(asked).toMatchObject({
      botId: target,
      lane: 'bots',
      chainId: yours.id,
      chainRoot: yours.id,
      chainDepth: 1,
      askedByBotId: yours.botId,
      askedByTurnId: yours.id,
      replyRequested: true,
      requestedByUserId: yours.requestedByUserId,
      status: 'queued',
    });
    asked.start(new Date());
    const further = BotTurnEntity.queueFromBot(asked, {
      botId: newId(),
      ...engine,
      replyRequested: false,
    });
    expect(further).toMatchObject({ chainId: yours.id, chainDepth: 2, askedByTurnId: asked.id });
  });

  it('gives the asked turn no more reach than the asking one: its zone and credential scopes', () => {
    const asking = BotTurnEntity.queue({
      organizationId: newId(),
      botId: newId(),
      requestedByUserId: newId(),
      ...engine,
      timeZone: 'Europe/Madrid',
      credentialScopes: ['bots:read'],
    });
    const asked = BotTurnEntity.queueFromBot(asking, {
      botId: newId(),
      ...engine,
      replyRequested: false,
    });
    expect(asked.timeZone).toBe('Europe/Madrid');
    expect(asked.credentialScopes).toEqual(['bots:read']);
  });

  it('answers an ask that ended on the asker, at its depth, marked as answering it', () => {
    const yours = running();
    const asked = BotTurnEntity.queueFromBot(yours, {
      botId: newId(),
      ...engine,
      replyRequested: true,
    });
    asked.start(new Date());
    asked.end('completed', new Date());
    const answer = BotTurnEntity.queueAnswer(asked, { botId: yours.botId, ...engine });
    expect(answer).toMatchObject({
      botId: yours.botId,
      lane: 'bots',
      chainId: yours.id,
      chainDepth: 0,
      askedByBotId: asked.botId,
      answersTurnId: asked.id,
      replyRequested: false,
    });
  });

  // What breaks this: the answer to an ask made from the owner's WhatsApp
  // chat picked up in the console, so it is never delivered to their phone.
  it('answers an ask made on WhatsApp in that conversation, as a WhatsApp turn', () => {
    const conversationId = randomUUID();
    const asking = BotTurnEntity.queue({
      organizationId: newId(),
      botId: newId(),
      requestedByUserId: newId(),
      ...engine,
      conversationId,
      origin: 'whatsapp',
      lane: 'owner',
      sourceKey: `whatsapp:${randomUUID()}:${randomUUID()}`,
    });
    const asked = BotTurnEntity.queueFromBot(asking, {
      botId: newId(),
      ...engine,
      replyRequested: true,
    });
    asked.start(new Date());
    asked.end('completed', new Date());

    const answer = BotTurnEntity.queueAnswer(asked, { botId: asking.botId, ...engine }, asking);

    expect(answer.conversationId).toBe(conversationId);
    expect(answer.origin).toBe('whatsapp');
    expect(answer.inConsole).toBe(false);
  });

  it('refuses to answer an ask still running, or a message that asked for no answer', () => {
    const yours = running();
    const asked = BotTurnEntity.queueFromBot(yours, {
      botId: newId(),
      ...engine,
      replyRequested: true,
    });
    asked.start(new Date());
    expect(() => BotTurnEntity.queueAnswer(asked, { botId: yours.botId, ...engine })).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringContaining('Only an ended ask is answered'),
      }),
    );
    const told = BotTurnEntity.queueFromBot(yours, {
      botId: newId(),
      ...engine,
      replyRequested: false,
    });
    told.start(new Date());
    told.end('completed', new Date());
    expect(() => BotTurnEntity.queueAnswer(told, { botId: yours.botId, ...engine })).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringContaining('Only an ended ask is answered'),
      }),
    );
  });

  it('queues nothing more for a turn whose sender no longer has an account', () => {
    const orphan = BotTurnEntity.create({
      id: randomUUID(),
      props: { ...running().getProps(), requestedByUserId: null },
    });
    expect(() =>
      BotTurnEntity.queueFromBot(orphan, { botId: newId(), ...engine, replyRequested: false }),
    ).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringContaining('no longer has an account'),
      }),
    );
  });
});

describe('BotTurnEntity.queue as a steer', () => {
  it('lets only a message of yours steer, never a routine run', () => {
    const steer = {
      organizationId: newId<OrganizationId>(),
      botId: newId<BotId>(),
      requestedByUserId: newId<UserId>(),
      provider: 'glm' as const,
      model: 'glm-5.3',
      effort: null,
      steer: true,
    };
    expect(BotTurnEntity.queue(steer).steer).toBe(true);
    expect(() => BotTurnEntity.queue({ ...steer, origin: 'routine' })).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringContaining('Only a message of yours steers'),
      }),
    );
  });
});

describe('BotTurnEntity.queue, effort', () => {
  const queued = (provider: 'chatgpt' | 'anthropic', model: string, effort: 'high' | null) =>
    BotTurnEntity.queue({
      organizationId: newId(),
      botId: newId(),
      requestedByUserId: newId(),
      provider,
      model,
      effort,
    });

  // What breaks this: a bot left on Auto runs at its model's own default, which
  // for GPT-6.2 Sol is low, so it barely reasons before it acts (Oppie,
  // 2026-11-25: 1,711 output tokens on a turn that started a session and a task).
  it('runs a bot on Auto on gpt-6.2-sol at medium, not the model’s low, and records it', () => {
    expect(queued('chatgpt', 'gpt-6.2-sol', null).effort).toBe('medium');
  });

  it('keeps the effort the owner chose, even below the floor’s default', () => {
    expect(queued('chatgpt', 'gpt-6.2-sol', 'high').effort).toBe('high');
  });

  it('leaves a model whose default is the floor or above to its own default', () => {
    expect(queued('chatgpt', 'gpt-6.1-terra', null).effort).toBeNull();
    expect(queued('anthropic', 'claude-opus-5-5', null).effort).toBeNull();
    expect(queued('anthropic', 'claude-fable-5-2', null).effort).toBeNull();
  });

  it('sends no effort to a model that takes none', () => {
    expect(queued('anthropic', 'claude-haiku-4-5', null).effort).toBeNull();
  });
});

// What breaks this: a write whose answer was lost taken for another worker's, or
// another worker's run of the same turn taken for this one.
describe('BotTurnEntity.isSameRunAs', () => {
  const at = (iso: string) => new Date(iso);
  const copy = (turn: BotTurnEntity, props: Partial<ReturnType<BotTurnEntity['getProps']>> = {}) =>
    BotTurnEntity.create({ id: turn.id, props: { ...turn.getProps(), ...props } });

  it('knows its own run as the database stored it', () => {
    const turn = running();
    expect(turn.isSameRunAs(copy(turn))).toBe(true);
    turn.end('completed', at('2026-10-01T10:00:00Z'));
    expect(turn.isSameRunAs(copy(turn))).toBe(true);
  });

  it.each([
    ['not started', { status: 'queued', startedAt: null }],
    ['started by another worker', { startedAt: at('2026-10-01T09:00:00Z') }],
    ['ended by another worker', { endedAt: at('2026-10-01T09:30:00Z') }],
    ['ended another way', { status: 'cancelled' }],
  ] as const)('is not a run %s', (_, props) => {
    const turn = running();
    turn.end('completed', at('2026-10-01T10:00:00Z'));
    expect(turn.isSameRunAs(copy(turn, props))).toBe(false);
  });
});

// What breaks this: an end that is tried again keeping the message a try that did
// not commit had held the answer for.
describe('BotTurnEntity.holdReplyFor', () => {
  it('goes by the last answer, none included', () => {
    const turn = running();
    turn.holdReplyFor(randomUUID());
    turn.holdReplyFor(null);
    expect(turn.heldForTurnId).toBeNull();
  });
});
