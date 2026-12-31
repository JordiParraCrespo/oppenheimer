import { testId } from '../../../../__tests__/ids.spec-support';
import {
  botMemoryDreamRepositoryFake,
  botMessageRepositoryFake,
  botStreamFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botDreamResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import type { DreamWrite } from '../../../database/bot-memory-dream.repository.port';
import { DreamBotMemoryCommand } from '../dream-bot-memory.command';
import { DreamBotMemoryCommandHandler } from '../dream-bot-memory.command-handler';

/**
 * A dream's write and its line in the chat. What breaks this: a line for a
 * dream that wrote nothing, or one dated by another clock.
 */
const DREAM: DreamWrite = {
  id: '5f0c6f0e-6f0b-4c0e-9a55-0d8f5a4f2f11',
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  read: [],
  facts: [],
  note: 'Tidied.',
};

function setup(outcome: 'applied' | 'changed') {
  const messages = botMessageRepositoryFake({ insertOnce: async () => true });
  const stream = botStreamFake({ publish: async () => undefined });
  const handler = new DreamBotMemoryCommandHandler(
    botDreamResolverFake({ dream: async () => DREAM }),
    botMemoryDreamRepositoryFake({ apply: async () => outcome }),
    messages,
    stream,
    CALL_CLOCK,
  );
  const run = () =>
    handler.execute(
      new DreamBotMemoryCommand({
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        force: false,
      }),
    );
  return { messages, stream, run };
}

describe('DreamBotMemoryCommandHandler', () => {
  it('says in the chat that the bot dreamed, dated now, and shows the line', async () => {
    const { messages, stream, run } = setup('applied');
    await run();
    const [line] = messages.insertOnce.mock.calls[0];
    expect(line.createdAt).toEqual(CALL_AT);
    expect(line.event).toMatchObject({ kind: 'dream', activity: 'dreamed' });
    expect(stream.publish).toHaveBeenCalledWith('bot-1', {
      type: 'message',
      turnId: null,
      messageId: line.id,
    });
  });

  it('says nothing of a dream refused because the memory changed meanwhile', async () => {
    const { messages, run } = setup('changed');
    await run();
    expect(messages.insertOnce).not.toHaveBeenCalled();
  });
});
