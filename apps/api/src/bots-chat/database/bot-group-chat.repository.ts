import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { BotResource } from '../../bots/bots.resource';
import { BotGroupChatMapper, type BotGroupChatRecord } from '../bot-group-chat.mapper';
import type { BotGroupChatEntity } from '../domain/bot-group-chat.entity';
import type { BotGroupChatLine } from '../domain/bot-group-chat.policy';
import { BotGroupChatOrmEntity } from './bot-group-chat.orm-entity';
import type {
  BotGroupChatRepositoryPort,
  BotGroupChatTurns,
} from './bot-group-chat.repository.port';
import { BotGroupChatLineOrmEntity } from './bot-group-chat-line.orm-entity';
import { BotGroupChatMemberOrmEntity } from './bot-group-chat-member.orm-entity';

@Injectable()
export class BotGroupChatRepository
  extends ScopedRepositoryBase<BotGroupChatOrmEntity>
  implements BotGroupChatRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'groupChat';

  constructor(
    @InjectRepository(BotGroupChatOrmEntity)
    protected readonly repository: Repository<BotGroupChatOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly mapper: BotGroupChatMapper,
  ) {
    super();
  }

  async findAll(scope: AccessScope, limit: number): Promise<BotGroupChatEntity[]> {
    // IDX_bot_group_chat_recent, read backwards.
    // A room is its maker's alone (BOTS_054 for anyone else's), so the
    // workspace's other rooms are neither shown nor counted in the limit.
    const chats = await this.scopedQuery(scope)
      .andWhere('groupChat.createdByUserId = :userId', { userId: scope.userId })
      .orderBy('groupChat.lastLineAt', 'DESC')
      .addOrderBy('groupChat.id', 'DESC')
      .limit(limit)
      .getMany();
    return this.withMembers(chats);
  }

  async findOne(scope: AccessScope, id: string): Promise<BotGroupChatEntity | null> {
    const chat = await this.scopedQuery(scope).andWhere('groupChat.id = :id', { id }).getOne();
    return chat ? ((await this.withMembers([chat]))[0] ?? null) : null;
  }

  async findForRun(organizationId: string, id: string): Promise<BotGroupChatEntity | null> {
    const chat = await this.repository.findOneBy({ organizationId, id });
    return chat ? ((await this.withMembers([chat]))[0] ?? null) : null;
  }

  async findByConversation(
    organizationId: string,
    conversationId: string,
  ): Promise<BotGroupChatEntity | null> {
    // PK_bot_conversation.
    const [row]: { groupChatId: string }[] = await this.dataSource.query(
      `SELECT "groupChatId" FROM bot_conversation
        WHERE "organizationId" = $1 AND id = $2 AND "groupChatId" IS NOT NULL`,
      [organizationId, conversationId],
    );
    return row ? this.findForRun(organizationId, row.groupChatId) : null;
  }

  async insert(chat: BotGroupChatEntity): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(BotGroupChatOrmEntity).insert(this.mapper.toPersistence(chat));
      await seatWithin(manager, chat);
    });
  }

  async save(chat: BotGroupChatEntity): Promise<'saved' | 'missing' | 'busy'> {
    return this.dataSource.transaction(async (manager) => {
      await lockRoom(manager, chat);
      if (await isAnswering(manager, chat, chat.memberIds)) return 'busy';
      const result = await manager
        .createQueryBuilder()
        .update(BotGroupChatOrmEntity)
        .set({ name: chat.name })
        .where('id = :id AND "organizationId" = :organizationId', {
          id: chat.id,
          organizationId: chat.organizationId,
        })
        .execute();
      if (result.affected !== 1) return 'missing';
      await manager.query(
        `DELETE FROM bot_group_chat_member WHERE "organizationId" = $1 AND "groupChatId" = $2`,
        [chat.organizationId, chat.id],
      );
      // A bot that left takes its part of the room with it, its turns and
      // messages there too (FK_bot_turn_conversation, FK_bot_message_conversation).
      await manager.query(
        `DELETE FROM bot_conversation
          WHERE "organizationId" = $1 AND "groupChatId" = $2 AND NOT ("botId" = ANY($3::uuid[]))`,
        [chat.organizationId, chat.id, [...chat.memberIds]],
      );
      await seatWithin(manager, chat);
      return 'saved';
    });
  }

  async delete(chat: BotGroupChatEntity): Promise<'deleted' | 'missing' | 'busy'> {
    // Its members, lines and conversations go with it (the FK_*_room and
    // FK_bot_conversation_group_chat cascades), unless a member is answering.
    return this.dataSource.transaction(async (manager) => {
      await lockRoom(manager, chat);
      if (await isAnswering(manager, chat, [])) return 'busy';
      const [, affected]: [unknown, number] = await manager.query(
        `DELETE FROM bot_group_chat WHERE "organizationId" = $1 AND id = $2`,
        [chat.organizationId, chat.id],
      );
      return affected === 1 ? 'deleted' : 'missing';
    });
  }

  async insertLine(line: BotGroupChatLine): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .update(BotGroupChatOrmEntity)
        .set({ lastLineAt: () => 'now()' })
        .where('id = :id AND "organizationId" = :organizationId', {
          id: line.groupChatId,
          organizationId: line.organizationId,
        })
        .execute();
      if (result.affected !== 1) return false;
      await manager
        .getRepository(BotGroupChatLineOrmEntity)
        .insert(this.mapper.lineToPersistence(line));
      return true;
    });
  }

  async findLines(
    organizationId: string,
    groupChatId: string,
    before: string | null,
    limit: number,
  ): Promise<BotGroupChatLine[]> {
    // IDX_bot_group_chat_line_room, read backwards from the line `before`.
    const query = this.dataSource
      .getRepository(BotGroupChatLineOrmEntity)
      .createQueryBuilder('line')
      .where('line.organizationId = :organizationId AND line.groupChatId = :groupChatId', {
        organizationId,
        groupChatId,
      });
    if (before) {
      query.andWhere(
        `(line.createdAt, line.id) < (
           SELECT "createdAt", id FROM bot_group_chat_line
            WHERE "organizationId" = :organizationId AND id = :before)`,
        { before },
      );
    }
    const records = await query
      .orderBy('line.createdAt', 'DESC')
      .addOrderBy('line.id', 'DESC')
      .limit(limit)
      .getMany();
    return records.map((record) => this.mapper.lineToDomain(record));
  }

  async findRecentLines(
    organizationId: string,
    groupChatId: string,
    limit: number,
  ): Promise<BotGroupChatLine[]> {
    return (await this.findLines(organizationId, groupChatId, null, limit)).reverse();
  }

  async findTurns(organizationId: string, groupChatId: string): Promise<BotGroupChatTurns[]> {
    // UQ_bot_conversation_group_chat for the room's conversations, then
    // IDX_bot_turn_conversation for their turns.
    const rows: { botId: string; lastTurnAt: Date; working: boolean }[] =
      await this.dataSource.query(
        `SELECT t."botId", MAX(t."createdAt") AS "lastTurnAt",
                BOOL_OR(t.status IN ('queued', 'running')) AS working
           FROM bot_conversation c
           JOIN bot_turn t ON t."organizationId" = c."organizationId" AND t."conversationId" = c.id
          WHERE c."organizationId" = $1 AND c."groupChatId" = $2
            AND t.origin = 'group_chat'
          GROUP BY t."botId"`,
        [organizationId, groupChatId],
      );
    return rows.map((row) => ({
      botId: row.botId,
      lastTurnAt: new Date(row.lastTurnAt),
      working: row.working === true,
    }));
  }

  async withRoomLock<T>(
    organizationId: string,
    groupChatId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    // A session lock on a connection of its own: the work's own statements run
    // on others, in their own transactions (an enqueue's), so a transaction
    // lock could not span them.
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    const key = roomLockKey(organizationId, groupChatId);
    try {
      await runner.query('SELECT pg_advisory_lock(hashtext($1))', [key]);
      try {
        return await work();
      } finally {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
      }
    } finally {
      await runner.release();
    }
  }

  async conversationFor(
    organizationId: string,
    groupChatId: string,
    botId: string,
  ): Promise<string> {
    await this.dataSource.query(
      `INSERT INTO bot_conversation ("organizationId", "botId", kind, "groupChatId", "chatId", "startsAtMessageId")
       VALUES ($1::uuid, $3::uuid, 'group', $2::uuid, $2::text, 0)
       ON CONFLICT ("organizationId", "groupChatId", "botId") WHERE "groupChatId" IS NOT NULL
       DO NOTHING`,
      [organizationId, groupChatId, botId],
    );
    const [row]: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM bot_conversation
        WHERE "organizationId" = $1 AND "groupChatId" = $2 AND "botId" = $3`,
      [organizationId, groupChatId, botId],
    );
    if (!row) throw new Error(`Group chat ${groupChatId} is gone`);
    return row.id;
  }

  /** The rooms with their members, by position (IDX_bot_group_chat_member_room). */
  private async withMembers(chats: BotGroupChatOrmEntity[]): Promise<BotGroupChatEntity[]> {
    if (chats.length === 0) return [];
    const members = await this.dataSource
      .getRepository(BotGroupChatMemberOrmEntity)
      .createQueryBuilder('member')
      .where('member.organizationId = :organizationId AND member.groupChatId IN (:...ids)', {
        organizationId: chats[0].organizationId,
        ids: chats.map((chat) => chat.id),
      })
      .orderBy('member.position', 'ASC')
      .getMany();
    return chats.map((chat) => {
      const record: BotGroupChatRecord = {
        chat,
        memberIds: members
          .filter((member) => member.groupChatId === chat.id)
          .map((member) => member.botId),
      };
      return this.mapper.toDomain(record);
    });
  }
}

/** The room's members, at their places. */
async function seatWithin(manager: EntityManager, chat: BotGroupChatEntity): Promise<void> {
  await manager.getRepository(BotGroupChatMemberOrmEntity).insert(
    chat.memberIds.map((botId, position) => ({
      organizationId: chat.organizationId,
      groupChatId: chat.id,
      botId,
      position,
    })),
  );
}

function roomLockKey(organizationId: string, groupChatId: string): string {
  return `bot_group_chat:${organizationId}:${groupChatId}`;
}

/**
 * The lock `withRoomLock` takes, for the length of a transaction: an edit or a
 * delete waits for the room to finish queuing its next member, and the room
 * waits for it, so no turn is queued between the edit's "is anyone answering"
 * and its delete.
 */
async function lockRoom(manager: EntityManager, chat: BotGroupChatEntity): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    roomLockKey(chat.organizationId, chat.id),
  ]);
}

/**
 * Whether a member of the room, other than those `staying`, has a turn in it
 * queued or running: deleted under it, the turn would strand its bot's queue
 * (BotTurnRepository.finish stages the next only when it updates its row).
 * Read under `lockRoom`, so no turn is queued after it.
 */
async function isAnswering(
  manager: EntityManager,
  chat: BotGroupChatEntity,
  staying: readonly string[],
): Promise<boolean> {
  const [row]: { busy: boolean }[] = await manager.query(
    `SELECT EXISTS (
        SELECT 1 FROM bot_conversation c
          JOIN bot_turn t ON t."organizationId" = c."organizationId" AND t."conversationId" = c.id
         WHERE c."organizationId" = $1 AND c."groupChatId" = $2 AND NOT (c."botId" = ANY($3::uuid[]))
           AND t.status IN ('queued', 'running')) AS busy`,
    [chat.organizationId, chat.id, [...staying]],
  );
  return row?.busy ?? false;
}
