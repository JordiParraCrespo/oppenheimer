import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotHostConversationOrmEntity } from '../database/bot-host-conversation.orm-entity';
import { BotHostConversationRepository } from '../database/bot-host-conversation.repository';
import type { BotHostChat } from '../database/bot-host-conversation.repository.port';
import { insertOrganization, insertUser } from './bot-rows.spec-support';

/**
 * Which Claude Code conversation a chat continues on a host, against a real
 * Postgres. What breaks this: a turn resuming another bot's or another
 * workspace's conversation, or an earlier one after a newer was reported.
 */
describe('BotHostConversationRepository (integration)', () => {
  let dataSource: DataSource;
  let conversations: BotHostConversationRepository;
  let chat: BotHostChat;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [BotHostConversationOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    conversations = new BotHostConversationRepository(
      dataSource.getRepository(BotHostConversationOrmEntity),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertBotRow(organizationId: string, userId: string): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO bot (id, "organizationId", "createdByUserId", name, description, "avatarColor", provider, model)
       VALUES ($1, $2, $3, 'Ops', '', 'mint', 'glm', 'glm-5.3')`,
      [id, organizationId, userId],
    );
    return id;
  }

  async function insertHost(userId: string): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [id, userId, randomUUID()],
    );
    return id;
  }

  let userId: string;
  beforeEach(async () => {
    const organizationId = await insertOrganization(dataSource);
    userId = await insertUser(dataSource);
    const botId = await insertBotRow(organizationId, userId);
    chat = { organizationId, botId, conversationId: botId, hostId: await insertHost(userId) };
  });

  it('continues the conversation last reported for the chat on that host, and none before its first turn there', async () => {
    const [first, second] = [randomUUID(), randomUUID()];
    expect((await conversations.find(chat)).isNone()).toBe(true);

    await conversations.remember(chat, first);
    await conversations.remember(chat, second);

    expect((await conversations.find(chat)).unwrap()).toBe(second);
    expect(
      await dataSource.query(
        `SELECT count(*)::int AS rows FROM bot_host_conversation WHERE "organizationId" = $1`,
        [chat.organizationId],
      ),
    ).toEqual([{ rows: 1 }]);
    expect((await conversations.find({ ...chat, hostId: await insertHost(userId) })).isNone()).toBe(
      true,
    );
  });

  it('never resumes a conversation another bot, or another workspace, holds under the same id', async () => {
    await conversations.remember(chat, randomUUID());

    const other = await insertBotRow(chat.organizationId, userId);
    expect((await conversations.find({ ...chat, botId: other })).isNone()).toBe(true);
    expect(
      (
        await conversations.find({ ...chat, organizationId: await insertOrganization(dataSource) })
      ).isNone(),
    ).toBe(true);
  });
});
