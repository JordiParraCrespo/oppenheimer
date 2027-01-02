import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import { BotErrors } from '../../../../bots/domain/bots.errors';
import { botMessageRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { BotMessageEntity } from '../../../domain/messages/bot-message.entity';
import { ExportBotConversationQuery } from '../export-bot-conversation.query';
import {
  EXPORT_PAGE_SIZE,
  ExportBotConversationQueryHandler,
} from '../export-bot-conversation.query-handler';

/**
 * Export reads the whole chat a page at a time, each page after the last
 * message of the one before, and stops at the first short page; a bot the
 * caller cannot see is `BOTS_001` before anything is read. The keyset itself
 * is the integration suite's.
 */
const ORG = newId<OrganizationId>();
const scope: AccessScope = {
  userId: newId(),
  organizationId: ORG,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const botId = newId<BotId>();

function messages(count: number): BotMessageEntity[] {
  return Array.from({ length: count }, (_, index) =>
    BotMessageEntity.createNew({
      organizationId: ORG,
      botId,
      turnId: randomUUID(),
      role: 'user',
      content: `Message ${index}`,
      steps: [],
      position: 0,
    }),
  );
}

async function collect(pages: AsyncIterable<BotMessageEntity[]>): Promise<BotMessageEntity[][]> {
  const read: BotMessageEntity[][] = [];
  for await (const page of pages) read.push(page);
  return read;
}

describe('ExportBotConversationQueryHandler', () => {
  it('reads page after page from the last message read, until a short page', async () => {
    const all = messages(EXPORT_PAGE_SIZE + 2);
    const pages = [all.slice(0, EXPORT_PAGE_SIZE), all.slice(EXPORT_PAGE_SIZE)];
    const findExportPage = vi.fn(async () => pages.shift() ?? []);
    const handler = new ExportBotConversationQueryHandler(
      botLookupFake({ bot: async () => storedBot({ id: botId }) }),
      botMessageRepositoryFake({ findExportPage }),
    );
    const read = await collect(await handler.execute(new ExportBotConversationQuery(scope, botId)));
    expect(read.flat()).toEqual(all);
    expect(findExportPage).toHaveBeenNthCalledWith(1, scope, botId, null, EXPORT_PAGE_SIZE);
    expect(findExportPage).toHaveBeenNthCalledWith(
      2,
      scope,
      botId,
      all[EXPORT_PAGE_SIZE - 1],
      EXPORT_PAGE_SIZE,
    );
    expect(findExportPage).toHaveBeenCalledTimes(2);
  });

  it('answers BOTS_001 for a bot the caller cannot see, before reading a message', async () => {
    const messages = botMessageRepositoryFake();
    const lookup = botLookupFake({
      bot: async () => {
        throw new AppError(BotErrors.NOT_FOUND);
      },
    });
    const handler = new ExportBotConversationQueryHandler(lookup, messages);
    await expect(
      handler.execute(new ExportBotConversationQuery(scope, botId)),
    ).rejects.toMatchObject({ code: 'BOTS_001' });
    expect(messages.findExportPage).not.toHaveBeenCalled();
  });
});
