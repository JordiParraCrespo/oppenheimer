import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import {
  botMemoryDreamRepositoryFake,
  botMessageRepositoryFake,
  botStreamFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import { type StoredDream, undoLineId } from '../../../domain/memory/bot-dream.policy';
import { UndoBotMemoryDreamCommand } from '../undo-bot-memory-dream.command';
import { UndoBotMemoryDreamCommandHandler } from '../undo-bot-memory-dream.command-handler';

/**
 * Undoing a bot's latest dream. What breaks this: the undo leaving no line the
 * bot can read; a line announced twice; nothing to undo answered as done. Which
 * facts come back is `bot-memory-dream.integration.spec.ts`.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();
const DREAM = '5f0c6f0e-6f0b-4c0e-9a55-0d8f5a4f2f11';
const undone = {
  id: DREAM,
  factsBefore: 12,
  factsAfter: 5,
  undoneAt: new Date('2026-12-01T09:00:00Z'),
} as StoredDream;

function setup(dream: StoredDream | null, inserted = true) {
  const lookup = botLookupFake({ bot: async () => bot });
  const messages = botMessageRepositoryFake({ insertOnce: async () => inserted });
  const stream = botStreamFake({ publish: async () => undefined });
  const handler = new UndoBotMemoryDreamCommandHandler(
    lookup,
    botMemoryDreamRepositoryFake({ undo: async () => dream }),
    messages,
    stream,
    CALL_CLOCK,
  );
  const run = () => handler.execute(new UndoBotMemoryDreamCommand({ scope, botId: bot.id }));
  return { lookup, messages, stream, run };
}

describe('UndoBotMemoryDreamCommandHandler', () => {
  it('tells the bot in its chat that the dream was undone, and shows the line', async () => {
    const { lookup, messages, stream, run } = setup(undone);

    expect(await run()).toBe(DREAM);

    expect(lookup.bot).toHaveBeenCalledWith(scope, bot.id);
    const [line] = messages.insertOnce.mock.calls[0];
    expect(line).toMatchObject({
      id: undoLineId(DREAM),
      organizationId: bot.organizationId,
      botId: bot.id,
      role: 'event',
      event: { kind: 'dream', activity: 'undone', factsBefore: 12, factsAfter: 5 },
    });
    expect(stream.publish).toHaveBeenCalledWith(bot.id, {
      type: 'message',
      turnId: null,
      messageId: line.id,
    });
  });

  it('dates the line by the undo, or by now for one stored with no instant', async () => {
    const dated = setup(undone);
    await dated.run();
    expect(dated.messages.insertOnce.mock.calls[0][0].createdAt).toEqual(undone.undoneAt);

    const undated = setup({ ...undone, undoneAt: null });
    await undated.run();
    expect(undated.messages.insertOnce.mock.calls[0][0].createdAt).toEqual(CALL_AT);
  });

  it('announces nothing when the chat already has the line', async () => {
    const { stream, run } = setup(undone, false);
    expect(await run()).toBe(DREAM);
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('refuses with BOTS_041 when there is no dream to undo, and writes nothing in the chat', async () => {
    const { messages, run } = setup(null);
    await expect(run()).rejects.toMatchObject({ code: 'BOTS_041' });
    expect(messages.insertOnce).not.toHaveBeenCalled();
  });
});
