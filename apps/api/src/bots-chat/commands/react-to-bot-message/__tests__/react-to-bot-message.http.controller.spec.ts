import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { botMessageRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { BotMessageEntity } from '../../../domain/messages/bot-message.entity';
import { BotMessageResponseMapper } from '../../../dtos/bot-message-response.mapper';
import { FindBotMessageQuery } from '../../../queries/find-bot-message/find-bot-message.query';
import { FindBotMessageQueryHandler } from '../../../queries/find-bot-message/find-bot-message.query-handler';
import { ReactToBotMessageCommand } from '../react-to-bot-message.command';
import { ReactToBotMessageHttpController } from '../react-to-bot-message.http.controller';

const scope = emptyScope('user-1', 'org-1');
const message = BotMessageEntity.createNew({
  organizationId: 'org-1',
  botId: 'bot-1',
  turnId: 'turn-1',
  role: 'assistant',
  content: 'Done.',
  steps: [],
  position: 0,
});

/** What breaks this: a reaction answered with another message, or read back outside the caller's workspace. */
describe('PUT /bots/:id/messages/:messageId/reaction', () => {
  it('sends the reaction, then answers the message as it is stored', async () => {
    const commands = commandBusFake(async () => message.id);
    const queries = queryBusFake(async () => message);
    const mapper = new BotMessageResponseMapper();
    const answer = await new ReactToBotMessageHttpController(commands, queries, mapper).react(
      scope,
      'bot-1',
      message.id,
      { emoji: '👍' },
    );
    expect(commands.execute).toHaveBeenCalledExactlyOnceWith(expect.any(ReactToBotMessageCommand));
    expect(commands.execute.mock.calls[0]?.[0]).toMatchObject({
      scope,
      botId: 'bot-1',
      messageId: message.id,
      emoji: '👍',
    });
    expect(queries.execute).toHaveBeenCalledExactlyOnceWith(
      new FindBotMessageQuery(scope, 'bot-1', message.id),
    );
    expect(answer).toEqual(mapper.toResponse(message));
  });
});

describe('FindBotMessageQueryHandler', () => {
  it("reads the message through the caller's scope, and says so when it is not there", async () => {
    const messages = botMessageRepositoryFake({
      findOne: async (_scope, _botId, messageId) =>
        messageId === message.id ? Some(message) : None,
    });
    const handler = new FindBotMessageQueryHandler(messages);
    await expect(
      handler.execute(new FindBotMessageQuery(scope, 'bot-1', message.id)),
    ).resolves.toBe(message);
    expect(messages.findOne).toHaveBeenCalledWith(scope, 'bot-1', message.id);
    await expect(
      handler.execute(new FindBotMessageQuery(scope, 'bot-1', 'gone')),
    ).rejects.toMatchObject({ code: 'BOTS_044' });
  });
});
