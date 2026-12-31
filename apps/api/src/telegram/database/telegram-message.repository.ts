import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { likeContains } from '@oppenheimer/backend-core';
import {
  claimSend,
  OutboxService,
  type SendClaim,
  type SendClaimStore,
} from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, Repository } from 'typeorm';
import type {
  TelegramChat,
  TelegramMessage,
  TelegramMessageDraft,
} from '../domain/telegram-message.types';
import { TelegramMessageMapper } from './telegram-message.mapper';
import { TelegramMessageOrmEntity } from './telegram-message.orm-entity';
import type {
  TelegramAccountRef,
  TelegramMessageRef,
  TelegramMessageRepositoryPort,
  TelegramMessagesOwed,
} from './telegram-message.repository.port';
import { TelegramSendClaimOrmEntity } from './telegram-send-claim.orm-entity';

/** What spends an account's daily share: the bots' own sends. */
const BOT_SENDS: SendClaimStore = {
  claims: TelegramSendClaimOrmEntity,
  recordedSql: `SELECT count(*) FROM telegram_message
    WHERE "organizationId" = $1 AND "accountId" = $2 AND "sentAt" >= $3
      AND "sentByBotId" IS NOT NULL`,
};

@Injectable()
export class TelegramMessageRepository implements TelegramMessageRepositoryPort {
  constructor(
    @InjectRepository(TelegramMessageOrmEntity)
    private readonly repository: Repository<TelegramMessageOrmEntity>,
    private readonly mapper: TelegramMessageMapper,
    private readonly outbox: OutboxService,
  ) {}

  async insertMany(
    messages: readonly TelegramMessageDraft[],
    owed?: TelegramMessagesOwed,
  ): Promise<TelegramMessageDraft[]> {
    if (messages.length === 0) return [];
    return this.outbox.transaction(async (manager) => {
      // UQ_telegram_message_external: what is already kept is skipped.
      const result = await manager
        .createQueryBuilder()
        .insert()
        .into(TelegramMessageOrmEntity)
        .values(messages.map((message) => this.mapper.toPersistence(message)))
        .orIgnore()
        .returning(['chatId', 'externalId'])
        .execute();
      const stored = new Set(
        (result.raw as { chatId: string; externalId: string }[]).map(
          (row) => `${row.chatId}/${row.externalId}`,
        ),
      );
      const inserted = messages.filter((message) =>
        stored.has(`${message.chatId}/${message.externalId}`),
      );
      const owing = inserted.flatMap((message) => {
        const event = owed?.eventFor(message);
        return event ? [{ message, event }] : [];
      });
      const starts = await lastNewWithin(
        manager,
        owing.map(({ message }) => message),
        owed?.ownerTelegramId ?? null,
      );
      const events = owing.flatMap(({ message, event }) => {
        const built = event(starts.get(`${message.chatId}/${message.externalId}`) ?? '0');
        return built ? [built] : [];
      });
      if (events.length > 0) await this.outbox.stageEvents(manager, events);
      return inserted;
    });
  }

  async chatsWrittenInSince(
    account: TelegramAccountRef,
    chatIds: readonly string[],
    since: Date,
  ): Promise<Set<string>> {
    if (chatIds.length === 0) return new Set();
    // IDX_telegram_message_chat, once for each chat.
    const rows: { chatId: string }[] = await this.repository.query(
      `SELECT asked."chatId" FROM unnest($3::varchar[]) AS asked("chatId")
        WHERE EXISTS (
          SELECT 1 FROM telegram_message m
           WHERE m."organizationId" = $1 AND m."accountId" = $2 AND m."chatId" = asked."chatId"
             AND m."fromBot" AND m."sentAt" >= $4)`,
      [account.organizationId, account.accountId, [...chatIds], since],
    );
    return new Set(rows.map((row) => row.chatId));
  }

  async recordBotSend(message: TelegramMessageDraft, claimId?: string): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .insert()
        .into(TelegramMessageOrmEntity)
        .values(this.mapper.toPersistence(message))
        .orUpdate(['sentByBotId'], ['organizationId', 'accountId', 'chatId', 'externalId'])
        .execute();
      if (claimId) await manager.delete(TelegramSendClaimOrmEntity, { id: claimId });
    });
  }

  /**
   * The oldest batch, picked through `IDX_telegram_message_account_sent` and deleted
   * by `ctid`. Messages of one instant go lowest `id` first, so the ones a batch
   * leaves are the ones every read calls newer.
   */
  async pruneBefore(account: TelegramAccountRef, before: Date, limit: number): Promise<number> {
    const [, affected]: [unknown, number] = await this.repository.query(
      `DELETE FROM telegram_message WHERE ctid = ANY (ARRAY(
         SELECT ctid FROM telegram_message
          WHERE "organizationId" = $1 AND "accountId" = $2 AND "sentAt" < $3
          ORDER BY "sentAt", id
          LIMIT $4))`,
      [account.organizationId, account.accountId, before, limit],
    );
    return affected;
  }

  /**
   * The batch past the newest `keep`, picked through
   * `IDX_telegram_message_account_sent`. Whether there is one is asked first, off the
   * index alone: every inbound batch asks, nearly none is past the cap, and picking
   * `ctid`s fetches each of the `keep` rows it walks over. That question is a count,
   * so only the pick breaks ties by `id`, which the index lacks.
   */
  async pruneBeyond(account: TelegramAccountRef, keep: number, limit: number): Promise<number> {
    const past: unknown[] = await this.repository.query(
      `SELECT 1 FROM telegram_message
        WHERE "organizationId" = $1 AND "accountId" = $2
        ORDER BY "sentAt" DESC
        OFFSET $3 LIMIT 1`,
      [account.organizationId, account.accountId, keep],
    );
    if (past.length === 0) return 0;
    const [, affected]: [unknown, number] = await this.repository.query(
      `DELETE FROM telegram_message WHERE ctid = ANY (ARRAY(
         SELECT ctid FROM telegram_message
          WHERE "organizationId" = $1 AND "accountId" = $2
          ORDER BY "sentAt" DESC, id DESC
          OFFSET $3 LIMIT $4))`,
      [account.organizationId, account.accountId, keep, limit],
    );
    return affected;
  }

  findChats(account: TelegramAccountRef, limit: number): Promise<TelegramChat[]> {
    return this.chats(account, limit, null);
  }

  async findByExternalIds(
    { organizationId, accountId }: TelegramAccountRef,
    refs: readonly TelegramMessageRef[],
  ): Promise<TelegramMessage[]> {
    // An empty list of conditions would match every row.
    if (refs.length === 0) return [];
    // UQ_telegram_message_external.
    const records = await this.repository.findBy(
      refs.map(({ chatId, externalId }) => ({ organizationId, accountId, chatId, externalId })),
    );
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findChat(account: TelegramAccountRef, chatId: string): Promise<Option<TelegramChat>> {
    const [chat] = await this.chats(account, 1, chatId);
    return chat ? Some(chat) : None;
  }

  /** The newest row of each chat (or of one), then the chats by it. */
  private async chats(
    account: TelegramAccountRef,
    limit: number,
    chatId: string | null,
  ): Promise<TelegramChat[]> {
    // One pass over the account's messages, or one chat's, of the columns that
    // decide, then each chat's one whole row by its key. The sort never carries
    // a text.
    const rows: Array<
      TelegramMessageOrmEntity & {
        messageCount: string;
        lastName: string | null;
        handle: string | null;
      }
    > = await this.repository.query(
      `SELECT m.*, newest."messageCount", newest."lastName", newest."handle" FROM (
         SELECT * FROM (
           SELECT DISTINCT ON ("chatId") id, "sentAt",
                  count(*) OVER (PARTITION BY "chatId") AS "messageCount",
                  (array_agg("chatName") FILTER (WHERE "chatName" IS NOT NULL)
                     OVER (PARTITION BY "chatId" ORDER BY "sentAt" DESC, id DESC
                           ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING))[1] AS "lastName",
                  (array_agg("senderUsername") FILTER (WHERE "senderUsername" IS NOT NULL
                                                         AND NOT "fromBot"
                                                         AND "senderId" = "chatId")
                     OVER (PARTITION BY "chatId" ORDER BY "sentAt" DESC, id DESC
                           ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING))[1] AS "handle"
             FROM telegram_message
            WHERE "organizationId" = $1 AND "accountId" = $2
              AND ($4::varchar IS NULL OR "chatId" = $4)
            ORDER BY "chatId", "sentAt" DESC, id DESC
         ) chats
         ORDER BY "sentAt" DESC, id DESC
         LIMIT $3) newest
       JOIN telegram_message m ON m.id = newest.id
       ORDER BY newest."sentAt" DESC, newest.id DESC`,
      [account.organizationId, account.accountId, limit, chatId],
    );
    return rows.map((row) => ({
      accountId: row.accountId,
      chatId: row.chatId,
      chatKind: row.chatKind,
      chatName: row.lastName ?? row.chatName,
      handle: row.chatKind === 'direct' ? row.handle : null,
      messageCount: Number(row.messageCount),
      last: this.mapper.toDomain(row),
    }));
  }

  async findInChat(
    account: TelegramAccountRef,
    chatId: string,
    limit: number,
    before: Date | null,
  ): Promise<TelegramMessage[]> {
    const query = this.repository
      .createQueryBuilder('message')
      .where('message.organizationId = :organizationId', account)
      .andWhere('message.accountId = :accountId', account)
      .andWhere('message.chatId = :chatId', { chatId });
    if (before) query.andWhere('message.sentAt < :before', { before });
    const records = await query
      .orderBy('message.sentAt', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .limit(limit)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async search(
    account: TelegramAccountRef,
    query: string,
    limit: number,
  ): Promise<TelegramMessage[]> {
    const records = await this.repository
      .createQueryBuilder('message')
      .where('message.organizationId = :organizationId', account)
      .andWhere('message.accountId = :accountId', account)
      .andWhere('message.text ILIKE :pattern', { pattern: likeContains(query) })
      .orderBy('message.sentAt', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .limit(limit)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async claimBotSend(account: TelegramAccountRef, since: Date, cap: number): Promise<SendClaim> {
    return claimSend(this.repository.manager, BOT_SENDS, account, since, cap);
  }

  async releaseBotSend(account: TelegramAccountRef, claimId: string): Promise<void> {
    await this.repository.manager.delete(TelegramSendClaimOrmEntity, { ...account, id: claimId });
  }
}

/**
 * Whether a stored message is a `/new`, as `telegramInboundAction` reads one
 * (an optional `@bot` and one word after it): the partial index
 * `IDX_telegram_message_new` holds only these, so the predicate is written
 * exactly as its `WHERE`.
 */
const TELEGRAM_NEW_COMMAND_SQL = `text ~* '^\\s*/new(@\\w+)?(\\s+\\S+)?\\s*$'`;

/**
 * For each message, keyed `chat/id`, the id of the owner's last `/new` in
 * its chat at or before it, the whole batch included since it is stored in
 * this transaction; '0' for none. Telegram numbers a chat's messages in
 * order, so this is the same whatever order the batch's events are later
 * delivered in. One query for the batch.
 */
async function lastNewWithin(
  manager: EntityManager,
  messages: readonly TelegramMessageDraft[],
  ownerTelegramId: string | null,
): Promise<Map<string, string>> {
  if (!ownerTelegramId || messages.length === 0) return new Map();
  const [first] = messages;
  // IDX_telegram_message_new, once per message: the /new rows are a handful.
  const rows: { key: string; startsAt: string }[] = await manager.query(
    `SELECT m.chat || '/' || m.ext AS key,
            COALESCE((
              SELECT MAX(n."externalId"::bigint) FROM telegram_message n
               WHERE n."organizationId" = $1 AND n."accountId" = $2 AND n."chatId" = m.chat
                 AND ${TELEGRAM_NEW_COMMAND_SQL.replace('text', 'n.text')}
                 AND n."senderId" = $3 AND n."externalId"::bigint <= m.ext::bigint
            ), 0)::text AS "startsAt"
       FROM unnest($4::text[], $5::text[]) AS m(chat, ext)`,
    [
      first.organizationId,
      first.accountId,
      ownerTelegramId,
      messages.map((message) => message.chatId),
      messages.map((message) => message.externalId),
    ],
  );
  return new Map(rows.map((row) => [row.key, row.startsAt]));
}
