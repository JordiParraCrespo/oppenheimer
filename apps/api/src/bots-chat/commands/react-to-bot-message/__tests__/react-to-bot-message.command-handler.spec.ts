import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botMessageRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { BotMessageEntity } from '../../../domain/messages/bot-message.entity';
import { ReactToBotMessageCommand } from '../react-to-bot-message.command';
import { ReactToBotMessageCommandHandler } from '../react-to-bot-message.command-handler';

/**
 * A reaction to a line of the chat: written once, answered by the message's
 * id, and refused on a line that takes none. What an emoji is, and which
 * lines take one, is `bot-message-reaction.entity.spec.ts`.
 */
const lineOf = (role: 'assistant' | 'activity') =>
  BotMessageEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    turnId: 'turn-1',
    role,
    content: role === 'activity' ? '' : 'Done.',
    steps: [],
    position: 0,
  });

function setup(message: BotMessageEntity | null) {
  const messages = botMessageRepositoryFake({
    findOne: async () => (message ? Some(message) : None),
    saveReaction: async () => undefined,
  });
  const handler = new ReactToBotMessageCommandHandler(messages);
  const react = (emoji: string | null) =>
    handler.execute(
      new ReactToBotMessageCommand({
        scope: emptyScope(testId('user-1'), testId('org-1')),
        botId: testId('bot-1'),
        messageId: message?.id ?? 'gone',
        emoji,
      }),
    );
  return { messages, react };
}

describe('ReactToBotMessageCommandHandler', () => {
  it('writes the reaction and answers the message it is on', async () => {
    const message = lineOf('assistant');
    const { messages, react } = setup(message);
    await expect(react('👍')).resolves.toBe(message.id);
    expect(messages.saveReaction).toHaveBeenCalledExactlyOnceWith(message);
    expect(message.reaction).toBe('👍');
  });

  it('writes nothing when that reaction is already there', async () => {
    const message = lineOf('assistant');
    message.react('👍');
    const { messages, react } = setup(message);
    await expect(react('👍')).resolves.toBe(message.id);
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });

  it.each([
    ['a message that is not there', null, 'BOTS_044'],
    ['a line that takes no reaction', lineOf('activity'), 'BOTS_045'],
  ])('refuses %s, and writes nothing', async (_name, message, code) => {
    const { messages, react } = setup(message);
    await expect(react('👍')).rejects.toMatchObject({ code });
    expect(messages.saveReaction).not.toHaveBeenCalled();
  });
});
