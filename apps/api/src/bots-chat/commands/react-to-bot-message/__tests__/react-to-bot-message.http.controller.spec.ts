import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { BotMessageEntity } from '../../../domain/messages/bot-message.entity';
import { BotMessageResponseMapper } from '../../../dtos/bot-message-response.mapper';
import { FindBotMessageQuery } from '../../../queries/find-bot-message/find-bot-message.query';
import { ReactToBotMessageCommand } from '../react-to-bot-message.command';
import { ReactToBotMessageHttpController } from '../react-to-bot-message.http.controller';

const scope = emptyScope(testId('user-1'), testId('org-1'));
const message = BotMessageEntity.createNew({
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  turnId: 'turn-1',
  role: 'assistant',
  content: 'Done.',
  steps: [],
  position: 0,
});

/** What breaks this: a reaction answered with another message. */
describe('PUT /bots/:id/messages/:messageId/reaction', () => {
  it('sends the reaction, then answers the message as it is stored', async () => {
    const commands = commandBusFake(async () => message.id);
    const queries = queryBusFake(async () => message);
    const mapper = new BotMessageResponseMapper();
    const answer = await new ReactToBotMessageHttpController(commands, queries, mapper).react(
      scope,
      testId('bot-1'),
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
      new FindBotMessageQuery(scope, testId('bot-1'), message.id),
    );
    expect(answer).toEqual(mapper.toResponse(message));
  });
});
