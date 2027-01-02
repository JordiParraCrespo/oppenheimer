import { testId } from '../../__tests__/ids.spec-support';
import { BotMessageEntity } from '../domain/messages/bot-message.entity';
import { BotTurnEntity } from '../domain/turns/bot-turn.entity';
import { BotConversationResponseMapper } from '../dtos/bot-conversation-response.mapper';
import { BotMessageResponseMapper } from '../dtos/bot-message-response.mapper';
import { BotTurnResponseMapper } from '../dtos/bot-turn-response.mapper';

/** What breaks this: a field of the page lost, renamed or moved, or the blocks of a running turn sent as `{}`. */
describe('BotConversationResponseMapper', () => {
  it('answers the page with its turns, and the stored blocks by turn', () => {
    const messages = new BotMessageResponseMapper();
    const turns = new BotTurnResponseMapper();
    const turn = BotTurnEntity.queue({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      requestedByUserId: testId('user-1'),
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      effort: null,
      timeZone: null,
      credentialScopes: null,
    });
    const line = BotMessageEntity.createNew({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      turnId: turn.id,
      role: 'user',
      content: 'Hi',
      steps: [],
      position: 0,
    });
    const answer = new BotConversationResponseMapper(messages, turns).toResponse({
      messages: [line],
      hasOlder: true,
      turns: [turn],
      messageCount: 7,
      storedTextBlocks: new Map([[turn.id, 2]]),
    });
    expect(JSON.stringify(answer)).toBe(
      JSON.stringify({
        messages: [messages.toResponse(line)],
        hasOlder: true,
        turns: [turns.toResponse(turn)],
        messageCount: 7,
        storedTextBlocks: { [turn.id]: 2 },
      }),
    );
  });
});
