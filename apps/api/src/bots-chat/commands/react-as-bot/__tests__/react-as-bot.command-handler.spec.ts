import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Option, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  botMessageRepositoryFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botChannelReplyResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import type {
  BotChannelReplyResolver,
  ChannelReactOutcome,
} from '../../../application/channels/bot-channel-reply.resolver';
import type { BotMessageRepositoryPort } from '../../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import {
  BotMessageEntity,
  type BotMessageProps,
} from '../../../domain/messages/bot-message.entity';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { ReactAsBotCommand } from '../react-as-bot.command';
import { ReactAsBotCommandHandler } from '../react-as-bot.command-handler';

/**
 * A bot's `react` tool, at its handler: it lands on the message that opened
 * the turn or the one named, only on the person's, only in the turn's own
 * conversation; in a channel's conversation, on the channel's message too,
 * kept only once the channel took it. Breaks if a bot can react in another
 * chat, to its own words, writes when it reacts with what is already there,
 * or shows in the console a reaction the channel never got.
 */
const scope = emptyScope(testId('u'), testId('org'));

const message = (props: Partial<BotMessageProps>) =>
  BotMessageEntity.createNew({
    organizationId: testId('org'),
    botId: testId('bot'),
    turnId: 'turn',
    role: 'user',
    content: 'Book the room',
    steps: [],
    position: 0,
    ...props,
  });

/** The turn a message on Slack opened, under the key that names that message. */
function slackTurnOf(id: string): BotTurnEntity {
  const queued = BotTurnEntity.queue({
    organizationId: testId('org'),
    botId: testId('bot'),
    conversationId: 'slack-thread',
    requestedByUserId: testId('u'),
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
    origin: 'slack',
    sourceKey: 'slack:key',
  });
  return BotTurnEntity.create({ id, props: queued.getProps() });
}

function handlerOver(
  found: BotMessageEntity | null,
  channel: { outcome?: ChannelReactOutcome; opening?: BotMessageEntity | null } = {},
) {
  const messages: Pick<BotMessageRepositoryPort, 'findOne' | 'findOpening' | 'saveReaction'> = {
    findOne: vi.fn(async () => Option(found)),
    findOpening: vi.fn(async () => Option(channel.opening === undefined ? found : channel.opening)),
    saveReaction: vi.fn(async () => undefined),
  };
  const turns: Pick<BotTurnRepositoryPort, 'findOne'> = {
    findOne: vi.fn(async () => (found?.turnId ? Some(slackTurnOf(found.turnId)) : None)),
  };
  const channels: Pick<BotChannelReplyResolver, 'react'> = {
    react: vi.fn(async () => channel.outcome ?? 'reacted'),
  };
  return {
    messages,
    channels,
    handler: new ReactAsBotCommandHandler(
      botMessageRepositoryFake(messages),
      botTurnRepositoryFake(turns),
      botChannelReplyResolverFake(channels),
    ),
  };
}

const react = (emoji: string | null, messageId: string | null = null, conversationId = 'bot') =>
  new ReactAsBotCommand({
    scope,
    organizationId: testId('org'),
    botId: testId('bot'),
    conversationId,
    turnId: 'turn',
    messageId,
    emoji,
  });

describe('ReactAsBotCommandHandler', () => {
  it('reacts to the message that opened the turn when none is named', async () => {
    const opening = message({});
    const { handler, messages } = handlerOver(opening);
    await expect(handler.execute(react('👍'))).resolves.toEqual({
      kind: 'reacted',
      messageId: opening.id,
    });
    expect(messages.findOpening).toHaveBeenCalledWith('org', 'turn');
    expect(opening.botReaction).toBe('👍');
    expect(messages.saveReaction).toHaveBeenCalledWith(opening);
  });

  it('refuses a message of another conversation and writes nothing', async () => {
    const { handler, messages } = handlerOver(message({ conversationId: 'whatsapp-chat' }));
    await expect(handler.execute(react('👍', 'm1'))).resolves.toEqual({ kind: 'no_message' });
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });

  it('says there is no message when the turn has none, or the one named is gone', async () => {
    const { handler, messages } = handlerOver(null);
    await expect(handler.execute(react('👍'))).resolves.toEqual({ kind: 'no_message' });
    await expect(handler.execute(react('👍', 'm1'))).resolves.toEqual({ kind: 'no_message' });
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });

  it('refuses its own words and writes nothing', async () => {
    const { handler, messages } = handlerOver(message({ role: 'assistant', content: 'Done.' }));
    await expect(handler.execute(react('👍', 'm1'))).resolves.toEqual({ kind: 'not_yours' });
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });

  it('writes nothing when the reaction is already the one there', async () => {
    const opening = message({ botReaction: '👍' });
    const { handler, messages } = handlerOver(opening);
    await handler.execute(react('👍'));
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });

  it('reacts on the channel’s message a turn opened on, then keeps it', async () => {
    const opening = message({ conversationId: 'slack-thread', botReaction: '👍' });
    const { handler, messages, channels } = handlerOver(opening);
    await expect(handler.execute(react('🎉', 'm1', 'slack-thread'))).resolves.toEqual({
      kind: 'reacted',
      messageId: opening.id,
    });
    expect(channels.react).toHaveBeenCalledWith(
      {
        organizationId: 'org',
        conversationId: 'slack-thread',
        botId: 'bot',
        sourceKey: 'slack:key',
      },
      '🎉',
      '👍',
    );
    expect(opening.botReaction).toBe('🎉');
    expect(messages.saveReaction).toHaveBeenCalledWith(opening);
  });

  it('keeps nothing when the channel did not take it', async () => {
    const opening = message({ conversationId: 'whatsapp-chat' });
    const { handler, messages } = handlerOver(opening, { outcome: 'not_sent' });
    await expect(handler.execute(react('👍', 'm1', 'whatsapp-chat'))).resolves.toEqual({
      kind: 'not_sent',
    });
    expect(opening.botReaction).toBeNull();
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });

  it('names no channel message for one folded into a turn another opened', async () => {
    const folded = message({ conversationId: 'whatsapp-chat' });
    const { handler, channels } = handlerOver(folded, {
      opening: message({ conversationId: 'whatsapp-chat' }),
      outcome: 'unreachable',
    });
    await handler.execute(react('👍', 'm1', 'whatsapp-chat'));
    expect(vi.mocked(channels.react).mock.calls[0]?.[0]).toMatchObject({ sourceKey: null });
  });
});
