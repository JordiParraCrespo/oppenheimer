import { randomUUID } from 'node:crypto';
import { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import { BotEntity } from '../../../../bots/domain/bot.entity';
import { BotErrors } from '../../../../bots/domain/bots.errors';
import {
  botMessageRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botModelAccessResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import type { BotModelAccessResolver } from '../../../application/turns/bot-model-access.resolver';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { telegramTurn } from '../../../domain/channels/bot-telegram-turn.policy';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { DeliverBotAnswerCommand } from '../deliver-bot-answer.command';
import { DeliverBotAnswerCommandHandler } from '../deliver-bot-answer.command-handler';

/**
 * An ask's answer going back: the asked turn's last text opens a turn of the
 * bot that asked, on that bot's engine, marked as from the bot that answered;
 * a failed ask says it failed. Nothing is queued for a message that asked for
 * no answer, an ask still running, or an asker since deleted; a repeated job
 * that finds the answer already queued publishes nothing. The answer's
 * uniqueness itself is the integration spec's.
 */
const organizationId = newId<OrganizationId>();
const userId = newId<UserId>();
const telegramConversationId = randomUUID();

function bot(name: string): BotEntity {
  return BotEntity.createNew({
    organizationId,
    createdByUserId: userId,
    name,
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'glm',
  });
}

const watched = watchUnexpectedCalls();

function setup(
  options: {
    ask?: boolean;
    end?: 'completed' | 'failed' | null;
    askerGone?: boolean;
    queued?: Awaited<ReturnType<BotTurnRepositoryPort['enqueueAnswer']>>;
    /** The asking turn, a Telegram one, in place of a console one. */
    askedOnTelegram?: boolean;
  } = {},
) {
  const ada = bot('Ada');
  const grace = bot('Grace');
  const engine = { provider: 'glm' as const, model: 'glm-5.3', effort: null };
  const yours = options.askedOnTelegram
    ? telegramTurn(
        { organizationId, botId: ada.id, requestedByUserId: userId, ...engine },
        {
          conversationId: telegramConversationId,
          telegramAccountId: randomUUID(),
          chatId: '123456789',
          messageId: '42',
          text: 'Ask Grace which PR is task 7.',
        },
      ).turn
    : BotTurnEntity.queue({ organizationId, botId: ada.id, requestedByUserId: userId, ...engine });
  yours.start(new Date());
  const asked = BotTurnEntity.queueFromBot(yours, {
    botId: grace.id,
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
    replyRequested: options.ask ?? true,
  });
  asked.start(new Date());
  const end = options.end === undefined ? 'completed' : options.end;
  if (end) asked.end(end, new Date(), end === 'failed' ? { error: 'The key was refused.' } : {});

  const turns = watched(
    botTurnRepositoryFake({
      findForRun: async (id) => {
        const stored = [asked, yours].find((turn) => turn.id === id);
        return stored ? Some(stored) : None;
      },
      enqueueAnswer: async () => options.queued ?? 'staged',
    }),
  );
  const messages = watched(
    botMessageRepositoryFake({
      findTurnTexts: async () => ['Looking it up.', 'PR 412 is task 7.'],
    }),
  );
  const access = {
    bot: vi.fn(async (_organizationId: string, id: string) => {
      if (id === ada.id && options.askerGone) throw new AppError(BotErrors.NOT_FOUND);
      return id === ada.id ? ada : grace;
    }),
  } satisfies Partial<BotModelAccessResolver>;
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const handler = new DeliverBotAnswerCommandHandler(
    turns,
    messages,
    stream,
    botModelAccessResolverFake(access),
  );
  const deliver = () => handler.execute(new DeliverBotAnswerCommand({ turnId: asked.id }));
  return { ada, grace, yours, asked, turns, stream, deliver };
}

describe('DeliverBotAnswerCommandHandler', () => {
  it('queues the asked turn’s last text on the asker, marked as answered by the bot that wrote it', async () => {
    const { ada, grace, asked, turns, stream, deliver } = setup();
    await deliver();
    const [turn, message] = turns.enqueueAnswer.mock.calls[0];
    expect(turn).toMatchObject({ botId: ada.id, lane: 'bots', answersTurnId: asked.id });
    expect(message).toMatchObject({ botId: ada.id, role: 'event', content: 'PR 412 is task 7.' });
    expect(message.event).toEqual({
      kind: 'bot_reply',
      fromBotId: grace.id,
      fromBotName: 'Grace',
      outcome: 'answered',
    });
    expect(stream.publish).toHaveBeenCalledWith(ada.id, {
      type: 'turn',
      turnId: turn.id,
      status: 'queued',
    });
  });

  it('tells the asker an ask failed, with why', async () => {
    const { turns, deliver } = setup({ end: 'failed' });
    await deliver();
    const [, message] = turns.enqueueAnswer.mock.calls[0];
    expect(message.content).toBe('The key was refused.');
    expect(message.event).toMatchObject({ kind: 'bot_reply', outcome: 'failed' });
  });

  it('queues nothing for a message that asked for no answer, an ask still running, or a deleted asker', async () => {
    for (const options of [{ ask: false }, { end: null }, { askerGone: true }]) {
      const { turns, stream, deliver } = setup(options);
      await deliver();
      expect(turns.enqueueAnswer).not.toHaveBeenCalled();
      expect(stream.publish).not.toHaveBeenCalled();
    }
  });

  it('publishes nothing when a repeated job finds the answer already queued', async () => {
    const { stream, deliver } = setup({ queued: 'duplicate' });
    await deliver();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  // Breaks if the handler stops reading the asking turn, which the entity's
  // own test cannot see: the answer to a question asked on Telegram then
  // lands only in the console chat and never reaches the owner's phone.
  it('queues the answer to an ask made on Telegram in that Telegram conversation, as a Telegram turn', async () => {
    const { ada, yours, turns, deliver } = setup({ askedOnTelegram: true });
    await deliver();
    expect(turns.findForRun).toHaveBeenCalledWith(yours.id);
    const [turn, message] = turns.enqueueAnswer.mock.calls[0];
    expect(turn).toMatchObject({
      botId: ada.id,
      conversationId: telegramConversationId,
      origin: 'telegram',
    });
    expect(message.conversationId).toBe(telegramConversationId);
  });
});
