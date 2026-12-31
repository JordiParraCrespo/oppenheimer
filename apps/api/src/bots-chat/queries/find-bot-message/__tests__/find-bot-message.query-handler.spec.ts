import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { botMessageRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { BotMessageEntity } from '../../../domain/messages/bot-message.entity';
import { FindBotMessageQuery } from '../find-bot-message.query';
import { FindBotMessageQueryHandler } from '../find-bot-message.query-handler';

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
