import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotGroupChatMapper } from '../bot-group-chat.mapper';
import { BotGroupChatOrmEntity } from '../database/bot-group-chat.orm-entity';
import { BotGroupChatRepository } from '../database/bot-group-chat.repository';
import { BotGroupChatLineOrmEntity } from '../database/bot-group-chat-line.orm-entity';
import { BotGroupChatMemberOrmEntity } from '../database/bot-group-chat-member.orm-entity';
import { BotGroupChatEntity } from '../domain/bot-group-chat.entity';
import { botLine, ownerLine } from '../domain/bot-group-chat.policy';

/**
 * Group chats on a real Postgres, through their repository: a room and its
 * members in order, its lines a page at a time newest first, a member's one
 * conversation in it, what goes when a bot leaves or the room is deleted,
 * and that a line is never written to a room that is gone. Who answers next
 * is `bot-group-chat.policy.spec.ts`.
 */
describe('bot group chats (integration)', () => {
  let dataSource: DataSource;
  let chats: BotGroupChatRepository;
  let organizationId: string;
  let userId: string;
  let botIds: string[];

  const scope = (): AccessScope => ({
    userId,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [BotGroupChatOrmEntity, BotGroupChatMemberOrmEntity, BotGroupChatLineOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    chats = new BotGroupChatRepository(
      dataSource.getRepository(BotGroupChatOrmEntity),
      dataSource,
      new BotGroupChatMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = randomUUID();
    userId = randomUUID();
    botIds = [randomUUID(), randomUUID(), randomUUID()];
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId}`],
    );
    for (const [index, botId] of botIds.entries()) {
      await dataSource.query(
        `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, $3)`,
        [botId, organizationId, `Bot ${index}`],
      );
    }
  });

  async function room(memberIds = botIds.slice(0, 2)): Promise<BotGroupChatEntity> {
    const chat = BotGroupChatEntity.createNew({
      organizationId,
      createdByUserId: userId,
      name: 'Launch',
      memberIds,
      now: new Date(),
    });
    await chats.insert(chat);
    return chat;
  }

  // What breaks this: members read back in another order, so the wrong bot answers first.
  it('stores a room with its members in the order given', async () => {
    const chat = await room([botIds[1] ?? '', botIds[0] ?? '']);
    const found = await chats.findOne(scope(), chat.id);
    expect(found?.memberIds).toEqual([botIds[1], botIds[0]]);
    expect(found?.createdByUserId).toBe(userId);
  });

  // What breaks this: a room listed in another workspace.
  it("never finds a room from another workspace's scope", async () => {
    const chat = await room();
    expect(await chats.findOne({ ...scope(), organizationId: randomUUID() }, chat.id)).toBeNull();
  });

  // What breaks this: another person's rooms listed in the same workspace, or
  // filling the page so the caller's own fall off it.
  it("lists only the rooms the caller made, the latest first, not a workspace-mate's", async () => {
    const mate = randomUUID();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Bo', $2, 'Bo', 'Li')`,
      [mate, `${mate}@example.com`],
    );
    const mine = await room();
    const theirs = BotGroupChatEntity.createNew({
      organizationId,
      createdByUserId: mate,
      name: 'Theirs',
      memberIds: botIds.slice(1, 3),
      now: new Date(),
    });
    await chats.insert(theirs);
    expect((await chats.findAll(scope(), 1)).map((chat) => chat.id)).toEqual([mine.id]);
    expect((await chats.findAll({ ...scope(), userId: mate }, 10)).map((chat) => chat.id)).toEqual([
      theirs.id,
    ]);
  });

  // What breaks this: a page that repeats or skips a line, or names its members by name.
  it('pages lines newest first, by the line before', async () => {
    const chat = await room();
    const lines = [0, 1, 2, 3, 4].map((minute) =>
      ownerLine({
        organizationId,
        groupChatId: chat.id,
        userId,
        content: `line ${minute}`,
        mentions: minute === 4 ? [botIds[0] ?? ''] : [],
        credentialScopes: null,
        now: new Date(Date.UTC(2026, 11, 3, 12, minute)),
      }),
    );
    for (const line of lines) expect(await chats.insertLine(line)).toBe(true);

    const first = await chats.findLines(organizationId, chat.id, null, 2);
    expect(first.map((line) => line.content)).toEqual(['line 4', 'line 3']);
    expect(first[0]?.mentions).toEqual([botIds[0]]);
    const second = await chats.findLines(organizationId, chat.id, first[1]?.id ?? null, 2);
    expect(second.map((line) => line.content)).toEqual(['line 2', 'line 1']);
    const recent = await chats.findRecentLines(organizationId, chat.id, 3);
    expect(recent.map((line) => line.content)).toEqual(['line 2', 'line 3', 'line 4']);
    // The room's last line time is the database's, as the line's own is.
    expect((await chats.findOne(scope(), chat.id))?.lastLineAt).toEqual(first[0]?.createdAt);
  });

  // What breaks this: an answer written into a room the person deleted meanwhile.
  it('writes no line to a room that is gone', async () => {
    const chat = await room();
    await chats.delete(chat);
    const line = ownerLine({
      organizationId,
      groupChatId: chat.id,
      userId,
      content: 'late',
      mentions: [],
      credentialScopes: null,
      now: new Date(),
    });
    expect(await chats.insertLine(line)).toBe(false);
  });

  // What breaks this: two conversations for one member, so its history splits.
  it('keeps one conversation per member and room, and finds the room from it', async () => {
    const chat = await room();
    const botId = botIds[0] ?? '';
    const first = await chats.conversationFor(organizationId, chat.id, botId);
    expect(await chats.conversationFor(organizationId, chat.id, botId)).toBe(first);
    expect((await chats.findByConversation(organizationId, first))?.id).toBe(chat.id);
  });

  // What breaks this: a bot that left still answering, or its turns left in the room.
  it('takes a leaving member with its conversation in the room, and keeps the lines', async () => {
    const chat = await room();
    const leaving = botIds[0] ?? '';
    const conversation = await chats.conversationFor(organizationId, chat.id, leaving);
    await chats.insertLine(
      botLine({
        organizationId,
        groupChatId: chat.id,
        botId: leaving,
        turnId: randomUUID(),
        kind: 'message',
        content: 'bye',
        mentions: [],
        now: new Date(),
      }),
    );
    chat.seat([botIds[1] ?? '', botIds[2] ?? '']);
    expect(await chats.save(chat)).toBe('saved');
    expect((await chats.findOne(scope(), chat.id))?.memberIds).toEqual([botIds[1], botIds[2]]);
    expect(await chats.findByConversation(organizationId, conversation)).toBeNull();
    expect(await chats.findLines(organizationId, chat.id, null, 10)).toHaveLength(1);
  });

  // What breaks this: a deleted bot's lines lost, or the room left with a dead member.
  it("leaves a deleted bot's lines with no author and drops it from the room", async () => {
    const chat = await room();
    const gone = botIds[0] ?? '';
    await chats.insertLine(
      botLine({
        organizationId,
        groupChatId: chat.id,
        botId: gone,
        turnId: randomUUID(),
        kind: 'message',
        content: 'still here',
        mentions: [],
        now: new Date(),
      }),
    );
    await dataSource.query(`DELETE FROM bot WHERE id = $1`, [gone]);
    const [line] = await chats.findLines(organizationId, chat.id, null, 10);
    expect(line).toMatchObject({ content: 'still here', authorBotId: null, author: 'bot' });
    expect((await chats.findOne(scope(), chat.id))?.memberIds).toEqual([botIds[1]]);
  });

  // What breaks this: a member queued between a delete's "is anyone answering" and the delete.
  it('waits to delete a room while the room is deciding who answers next', async () => {
    const chat = await room();
    let deleted: Promise<string> | undefined;
    let settledInside = false;
    await chats.withRoomLock(organizationId, chat.id, async () => {
      deleted = chats.delete(chat);
      void deleted.then(() => {
        settledInside = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(settledInside).toBe(false);
    expect(await deleted).toBe('deleted');
  });

  // What breaks this: a room's member in another workspace.
  it('refuses a member from another workspace', async () => {
    const stranger = randomUUID();
    const otherOrg = randomUUID();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Other', $2)`,
      [otherOrg, `other-${otherOrg}`],
    );
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Stranger')`,
      [stranger, otherOrg],
    );
    await expect(room([botIds[0] ?? '', stranger])).rejects.toThrow(/FK_bot_group_chat_member_bot/);
    expect(await chats.findAll(scope(), 10)).toEqual([]);
  });
});
