import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { foreignKeyViolationOf } from '@oppenheimer/backend-ddd/persistence';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, In, Repository, type SelectQueryBuilder } from 'typeorm';
import { BOT_CHAT_STATE_REPOSITORY } from '../../bots/bots.di-tokens';
import { BotResource } from '../../bots/bots.resource';
import type {
  BotChatStateRepositoryPort,
  BotRef,
  BotWordsLeft,
} from '../../bots/database/bot-chat-state.repository.port';
import { BOT_WORD_ROLES } from '../../bots/domain/bot-words.policy';
import type { ChannelTurnLine } from '../domain/channels/bot-channel-turn.policy';
import type { SummarizableMessage } from '../domain/memory/bot-summary.policy';
import type {
  BotMessageEntity,
  BotMessageReactionField,
} from '../domain/messages/bot-message.entity';
import { claimShownWithin } from './bot-attachment.repository';
import { lockBot } from './bot-lock.repository';
import { BotMessageMapper } from './bot-message.mapper';
import { BotMessageOrmEntity } from './bot-message.orm-entity';
import {
  type BotMessageRepositoryPort,
  TurnGoneError,
  UnstorableStepsError,
} from './bot-message.repository.port';
import {
  BotMessageWriteRepository,
  ensureConsoleWithin,
  MESSAGE_COLUMNS,
  MESSAGE_VALUES,
  messageParameters,
} from './bot-message-write.repository';
import { BotTurnOrmEntity } from './bot-turn.orm-entity';

@Injectable()
export class BotMessageRepository
  extends ScopedRepositoryBase<BotMessageOrmEntity>
  implements BotMessageRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'message';

  constructor(
    @InjectRepository(BotMessageOrmEntity)
    protected readonly repository: Repository<BotMessageOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly mapper: BotMessageMapper,
    private readonly writes: BotMessageWriteRepository,
    @Inject(BOT_CHAT_STATE_REPOSITORY) private readonly chatState: BotChatStateRepositoryPort,
  ) {
    super();
  }

  async insert(message: BotMessageEntity): Promise<void> {
    try {
      await this.dataSource.transaction(async (manager) => {
        await this.writes.insertWithin(manager, message);
        // The images a bot showed; yours are claimed by the send, by its own rule.
        if (message.role === 'assistant') await claimShownWithin(manager, message);
      });
    } catch (error) {
      throw isTurnGone(error) ? new TurnGoneError(error) : error;
    }
  }

  async insertOnce(message: BotMessageEntity): Promise<boolean> {
    await ensureConsoleWithin(this.dataSource.manager, message);
    // At the time it happened, not now; a bot deleted since leaves the line
    // nowhere to go, and nothing is stored.
    const stored: { id: string }[] = await this.dataSource.query(
      `INSERT INTO bot_message (${MESSAGE_COLUMNS}, "createdAt")
       SELECT ${MESSAGE_VALUES}, $13
        WHERE EXISTS (SELECT 1 FROM bot_conversation WHERE "organizationId" = $2 AND id = $11)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [...messageParameters(this.mapper.toPersistence(message)), message.createdAt],
    );
    return stored.length === 1;
  }

  async findOne(
    scope: AccessScope,
    botId: BotId,
    messageId: string,
  ): Promise<Option<BotMessageEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('message.id = :messageId AND message.botId = :botId', { messageId, botId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async saveReaction(message: BotMessageEntity): Promise<void> {
    if (message.editedReactions.size === 0) return;
    const changes: Partial<Pick<BotMessageOrmEntity, BotMessageReactionField>> = {};
    for (const field of message.editedReactions) changes[field] = message[field];
    await this.repository
      .createQueryBuilder()
      .update(BotMessageOrmEntity)
      .set(changes)
      .where('id = :id AND "organizationId" = :organizationId', {
        id: message.id,
        organizationId: message.organizationId,
      })
      .execute();
  }

  async saveReading(message: BotMessageEntity): Promise<void> {
    // The mapper's columns, so they are what an insert writes: cleaned for Postgres.
    const { content, pendingMedia, attachments } = this.mapper.toPersistence(message);
    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update(BotMessageOrmEntity)
        .set({
          content,
          pendingMedia: () => ':pendingMedia::jsonb',
          attachments: () => ':attachments::jsonb',
        })
        .setParameter('pendingMedia', pendingMedia ? JSON.stringify(pendingMedia) : null)
        .setParameter('attachments', JSON.stringify(attachments))
        .where('id = :id AND "organizationId" = :organizationId', {
          id: message.id,
          organizationId: message.organizationId,
        })
        .execute();
      await claimShownWithin(manager, message);
    });
  }

  async saveSteps(message: BotMessageEntity): Promise<void> {
    // The mapper's steps, so they are what an insert writes: cleaned for Postgres.
    const { steps } = this.mapper.toPersistence(message);
    try {
      await this.repository
        .createQueryBuilder()
        .update(BotMessageOrmEntity)
        .set({ steps: () => ':steps::jsonb' })
        .setParameter('steps', JSON.stringify(steps))
        .where('id = :id AND "organizationId" = :organizationId', {
          id: message.id,
          organizationId: message.organizationId,
        })
        .execute();
    } catch (error) {
      throw isDataException(error) ? new UnstorableStepsError(error) : error;
    }
  }

  async placeSteer(
    turn: { organizationId: OrganizationId; id: string },
    steer: { messageId: string; position: number },
    at: Date,
  ): Promise<void> {
    // PK_bot_message.
    await this.repository
      .createQueryBuilder()
      .update(BotMessageOrmEntity)
      .set({ position: steer.position, createdAt: at })
      .where('id = :messageId AND "organizationId" = :organizationId AND "turnId" = :turnId', {
        messageId: steer.messageId,
        organizationId: turn.organizationId,
        turnId: turn.id,
      })
      .execute();
  }

  async removeTurnWords(
    turn: { organizationId: OrganizationId; id: string; botId: BotId },
    messageIds: readonly string[],
  ): Promise<void> {
    if (messageIds.length === 0) return;
    await this.dataSource.transaction(async (manager) => {
      // Words said meanwhile wait to write the bot's line until this has.
      if (!(await lockBot(manager, turn))) return;
      // PK_bot_message; only the turn's own words.
      await manager.query(
        `DELETE FROM bot_message
          WHERE "organizationId" = $1 AND "turnId" = $2 AND role = 'assistant' AND id = ANY($3::uuid[])`,
        [turn.organizationId, turn.id, messageIds],
      );
      // The sidebar's line: the newest words left.
      await this.chatState.replaceWordsWithin(manager, turn, await wordsLeftWithin(manager, turn));
    });
  }

  async findConversation(
    scope: AccessScope,
    conversationId: string,
    limit: number,
    beforeId: string | null = null,
  ): Promise<BotMessageEntity[]> {
    // IDX_bot_message_conversation, read backwards; the cursor is the stored
    // row's own time, so a page boundary keeps the database's microseconds. A cursor not in this conversation reads nothing.
    const query = this.scopedQuery(scope).andWhere('message.conversationId = :conversationId', {
      conversationId,
    });
    if (beforeId) {
      query.andWhere(
        `(message.createdAt, message.position, message.id) < (SELECT c."createdAt", c."position", c.id FROM bot_message c WHERE c."organizationId" = message."organizationId" AND c."conversationId" = :conversationId AND c.id = :beforeId)`,
        { beforeId },
      );
    }
    const records = await query
      .orderBy('message.createdAt', 'DESC')
      .addOrderBy('message.position', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .take(limit)
      .getMany();
    return records.reverse().map((record) => this.mapper.toDomain(record));
  }

  async search(
    scope: AccessScope,
    conversationId: string,
    query: string,
    limit: number,
  ): Promise<BotMessageEntity[]> {
    // IDX_bot_message_search for the words, IDX_bot_message_conversation for
    // the conversation; the role predicate is the index's own, so the planner
    // can use it.
    const records = await this.scopedQuery(scope)
      .andWhere('message.conversationId = :conversationId', { conversationId })
      .andWhere('message.role IN (:...words)', { words: BOT_WORD_ROLES })
      .andWhere(
        `to_tsvector('simple', message.content) @@ websearch_to_tsquery('simple', :query)`,
        {
          query,
        },
      )
      .orderBy(
        `ts_rank(to_tsvector('simple', message.content), websearch_to_tsquery('simple', :query))`,
        'DESC',
      )
      .addOrderBy('message.createdAt', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .take(limit)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async countConversation(scope: AccessScope, conversationId: string): Promise<number> {
    // IDX_bot_message_conversation.
    return this.scopedQuery(scope)
      .andWhere('message.conversationId = :conversationId', { conversationId })
      .andWhere(`message.role <> 'activity'`)
      .getCount();
  }

  async countTextBlocks(
    scope: AccessScope,
    turnIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (turnIds.length === 0) return new Map();
    // IDX_bot_message_turn.
    const rows: { turnId: string; count: string }[] = await this.scopedQuery(scope)
      .select('message.turnId', 'turnId')
      .addSelect('COUNT(*)', 'count')
      .andWhere('message.turnId IN (:...turnIds)', { turnIds })
      .andWhere(`message.role = 'assistant'`)
      .andWhere(`message.content <> ''`)
      .groupBy('message.turnId')
      .getRawMany();
    return new Map(rows.map((row) => [row.turnId, Number(row.count)]));
  }

  async findExportPage(
    scope: AccessScope,
    conversationId: string,
    after: BotMessageEntity | null,
    limit: number,
  ): Promise<BotMessageEntity[]> {
    // IDX_bot_message_conversation, read forwards; the cursor is the stored
    // row's own time, so a page boundary keeps the database's microseconds.
    const query = this.scopedQuery(scope).andWhere('message.conversationId = :conversationId', {
      conversationId,
    });
    if (after) {
      query.andWhere(
        `(message.createdAt, message.position, message.id) > (SELECT c."createdAt", c."position", c.id FROM bot_message c WHERE c."organizationId" = :cursorOrganizationId AND c.id = :afterId)`,
        { cursorOrganizationId: after.organizationId, afterId: after.id },
      );
    }
    const records = await query
      .orderBy('message.createdAt', 'ASC')
      .addOrderBy('message.position', 'ASC')
      .addOrderBy('message.id', 'ASC')
      .take(limit)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOpening(
    organizationId: OrganizationId,
    turnId: string,
  ): Promise<Option<BotMessageEntity>> {
    // IDX_bot_message_turn.
    const record = await this.repository.findOne({
      where: { organizationId, turnId, role: In(['user', 'event']) },
      order: { position: 'ASC' },
    });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findTurnTexts(organizationId: OrganizationId, turnId: string): Promise<string[]> {
    // IDX_bot_message_turn.
    const records = await this.repository.find({
      where: { organizationId, turnId, role: 'assistant' },
      order: { position: 'ASC' },
      select: { id: true, content: true, position: true },
    });
    return records.map((record) => record.content);
  }

  async findTurnLines(organizationId: OrganizationId, turnId: string): Promise<ChannelTurnLine[]> {
    // IDX_bot_message_turn.
    const records = await this.repository.find({
      where: { organizationId, turnId, role: In(['assistant', 'activity']) },
      order: { position: 'ASC' },
      select: { id: true, role: true, content: true, position: true },
    });
    return records.map((record) => this.mapper.toChannelTurnLine(record));
  }

  async turnCalledTools(organizationId: OrganizationId, turnId: string): Promise<boolean> {
    // IDX_bot_message_turn.
    const rows: unknown[] = await this.repository.query(
      `SELECT 1 FROM bot_message
        WHERE "organizationId" = $1 AND "turnId" = $2 AND jsonb_array_length(steps) > 0
        LIMIT 1`,
      [organizationId, turnId],
    );
    return rows.length > 0;
  }

  async findHistory(
    organizationId: OrganizationId,
    conversationId: string,
    turnId: string,
    afterMessageId: string | null,
    limit: number,
    contactsOnly = false,
  ): Promise<BotMessageEntity[]> {
    // IDX_bot_message_conversation: the conversation's messages before this
    // turn was sent.
    const query = this.repository
      .createQueryBuilder('message')
      .where(
        'message.organizationId = :organizationId AND message.conversationId = :conversationId',
        { organizationId, conversationId },
      )
      .andWhere('(message.turnId IS NULL OR message.turnId <> :turnId)', { turnId })
      .andWhere(
        `message.createdAt < (SELECT t."createdAt" FROM bot_turn t WHERE t."organizationId" = :organizationId AND t.id = :turnId)`,
      );
    if (contactsOnly) {
      // PK_bot_turn, once per message read.
      query.andWhere(
        `EXISTS (SELECT 1 FROM bot_turn t WHERE t.id = message."turnId" AND t.contact IS NOT NULL)`,
      );
    }
    const records = await after(query, afterMessageId)
      .orderBy('message.createdAt', 'DESC')
      .addOrderBy('message.position', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .take(limit)
      .getMany();
    return records.reverse().map((record) => this.mapper.toDomain(record));
  }

  async findRecent(
    organizationId: OrganizationId,
    botId: BotId,
    limit: number,
  ): Promise<BotMessageEntity[]> {
    // IDX_bot_message_bot, scanned backwards.
    const records = await this.repository
      .createQueryBuilder('message')
      .where('message.organizationId = :organizationId AND message.botId = :botId', {
        organizationId,
        botId,
      })
      .andWhere(`message.role <> 'activity'`)
      // A contact's turn is not the owner's words: a dream never learns from it.
      // PK_bot_turn, once per message read.
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM bot_turn t WHERE t.id = message."turnId" AND t.contact IS NOT NULL)`,
      )
      .orderBy('message.createdAt', 'DESC')
      .addOrderBy('message.position', 'DESC')
      .take(limit)
      .getMany();
    return records.reverse().map((record) => this.mapper.toDomain(record));
  }

  async findUncovered(
    organizationId: OrganizationId,
    botId: BotId,
    afterMessageId: string | null,
    limit: number,
  ): Promise<SummarizableMessage[]> {
    // IDX_bot_message_conversation, read forwards from the cutoff: the
    // console chat's, the one the summary covers; each message's turn by its
    // primary key, for whether it has ended. A line outside any turn has
    // nothing to wait for.
    const query = this.repository
      .createQueryBuilder('message')
      .leftJoin(
        BotTurnOrmEntity,
        'turn',
        'turn.organizationId = message.organizationId AND turn.id = message.turnId',
      )
      .addSelect('turn.status', 'turnStatus')
      .where(
        'message.organizationId = :organizationId AND message.conversationId = :conversationId',
        { organizationId, conversationId: botId },
      );
    const { entities, raw } = await after(query, afterMessageId)
      .orderBy('message.createdAt', 'ASC')
      .addOrderBy('message.position', 'ASC')
      .addOrderBy('message.id', 'ASC')
      .limit(limit)
      .getRawAndEntities<{ turnStatus: string }>();
    return entities.map((record, index) =>
      this.mapper.toSummarizable(record, raw[index]?.turnStatus),
    );
  }
}

/**
 * Only the messages after `afterMessageId` in the order the chat is read,
 * `(createdAt, position, id)`, compared on the stored row itself so the cutoff
 * keeps the database's microseconds and a message sharing its instant is not
 * taken for covered; every message when there is no cutoff, none past a
 * cutoff that is gone. The time alone bounds the index range.
 */
function after(
  query: SelectQueryBuilder<BotMessageOrmEntity>,
  afterMessageId: string | null,
): SelectQueryBuilder<BotMessageOrmEntity> {
  if (!afterMessageId) return query;
  const cutoff = `FROM bot_message c WHERE c."organizationId" = :organizationId AND c.id = :afterMessageId`;
  return query
    .andWhere(`message.createdAt >= (SELECT c."createdAt" ${cutoff})`, { afterMessageId })
    .andWhere(
      `(message.createdAt, message.position, message.id) > (SELECT c."createdAt", c."position", c.id ${cutoff})`,
    );
}

/**
 * Postgres refused a value, not the statement: SQLSTATE class 22 (a NUL,
 * an escape `jsonb` will not take, malformed JSON). A lost connection or a
 * broken constraint is not one.
 */
export function isDataException(error: unknown): boolean {
  const own = error as { code?: unknown };
  const driver = (error as { driverError?: typeof own }).driverError ?? own;
  return typeof driver.code === 'string' && driver.code.startsWith('22');
}

/** A message whose turn is gone. */
function isTurnGone(error: unknown): boolean {
  return foreignKeyViolationOf(error) === 'FK_bot_message_turn';
}

/** The newest words of the bot's chats, and when it last spoke itself. */
async function wordsLeftWithin(
  manager: EntityManager,
  { organizationId, botId }: BotRef,
): Promise<BotWordsLeft> {
  const [last]: NonNullable<BotWordsLeft['last']>[] = await manager.query(
    `SELECT content, "createdAt" AS at FROM bot_message
      WHERE "organizationId" = $1 AND "botId" = $2 AND role = ANY($3) AND content <> ''
      ORDER BY "createdAt" DESC, position DESC
      LIMIT 1`,
    [organizationId, botId, BOT_WORD_ROLES],
  );
  const [{ lastReplyAt }]: Pick<BotWordsLeft, 'lastReplyAt'>[] = await manager.query(
    `SELECT max("createdAt") AS "lastReplyAt" FROM bot_message
      WHERE "organizationId" = $1 AND "botId" = $2 AND role = 'assistant' AND content <> ''`,
    [organizationId, botId],
  );
  return { last: last ?? null, lastReplyAt };
}
