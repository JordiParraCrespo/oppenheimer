import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, In, Not, Repository } from 'typeorm';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import type { WhatsappRouteChanges } from '../domain/whatsapp-chat-route.policy';
import { WhatsappChatGrantMapper } from './whatsapp-chat-grant.mapper';
import { WhatsappChatGrantOrmEntity } from './whatsapp-chat-grant.orm-entity';
import type {
  WhatsappChatGrantRepositoryPort,
  WhatsappGrantColumn,
  WhatsappGrantsOf,
} from './whatsapp-chat-grant.repository.port';

@Injectable()
export class WhatsappChatGrantRepository implements WhatsappChatGrantRepositoryPort {
  constructor(
    @InjectRepository(WhatsappChatGrantOrmEntity)
    private readonly repository: Repository<WhatsappChatGrantOrmEntity>,
    private readonly mapper: WhatsappChatGrantMapper,
  ) {}

  async findAll(of: WhatsappGrantsOf): Promise<WhatsappChatGrantEntity[]> {
    const records = await this.repository.find({
      where: { organizationId: of.organizationId, accountId: of.accountId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findById(of: WhatsappGrantsOf, id: string): Promise<Option<WhatsappChatGrantEntity>> {
    const record = await this.repository.findOneBy({
      organizationId: of.organizationId,
      accountId: of.accountId,
      id,
    });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findByChat(of: WhatsappGrantsOf, chatId: string): Promise<Option<WhatsappChatGrantEntity>> {
    const record = await this.repository.findOneBy({
      organizationId: of.organizationId,
      accountId: of.accountId,
      chatId,
    });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(grant: WhatsappChatGrantEntity, limit: number): Promise<CappedInsertOutcome> {
    const { organizationId, accountId, chatId } = grant;
    return this.repository.manager.transaction(async (manager) => {
      await lockNewGrants(manager, grant);
      const repository = manager.getRepository(WhatsappChatGrantOrmEntity);
      if (await repository.existsBy({ organizationId, accountId, chatId })) return 'taken';
      const allowed = await repository.countBy({ organizationId, accountId });
      if (allowed >= limit) return 'limit_reached';
      await repository.insert(this.mapper.toPersistence(grant));
      return 'inserted';
    });
  }

  async save(
    grant: WhatsappChatGrantEntity,
    changed: readonly [WhatsappGrantColumn, ...WhatsappGrantColumn[]],
  ): Promise<void> {
    await this.repository.update(
      { id: grant.id, organizationId: grant.organizationId, accountId: grant.accountId },
      Object.fromEntries(changed.map((column) => [column, grant[column]])),
    );
  }

  async delete(grant: WhatsappChatGrantEntity): Promise<void> {
    await this.repository.delete({
      id: grant.id,
      organizationId: grant.organizationId,
      accountId: grant.accountId,
    });
  }

  async route(
    of: WhatsappGrantsOf,
    changes: WhatsappRouteChanges,
    limit: number,
  ): Promise<'routed' | 'limit_reached'> {
    const { delete: removed, save: saved, insert: added } = changes;
    if (removed.length + saved.length + added.length === 0) return 'routed';
    // At most WHATSAPP_ROUTE_CHATS_MAX rows in all.
    return this.repository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(WhatsappChatGrantOrmEntity);
      if (added.length > 0) {
        await lockNewGrants(manager, of);
        // Neither what it removes nor a chat allowed meanwhile, which `added` holds already.
        const others = await repository.countBy({
          organizationId: of.organizationId,
          accountId: of.accountId,
          chatId: Not(In([...removed, ...added].map((grant) => grant.chatId))),
        });
        if (others + added.length > limit) return 'limit_reached';
      }
      // By chat, so two changes of the same chats wait for each other instead
      // of deadlocking on rows taken in two orders (UQ_whatsapp_chat_grant_chat).
      await manager.query(
        `SELECT id FROM whatsapp_chat_grant
          WHERE "organizationId" = $1 AND "accountId" = $2 AND "chatId" = ANY($3::varchar[])
          ORDER BY "chatId" FOR UPDATE`,
        [
          of.organizationId,
          of.accountId,
          [...removed, ...saved, ...added].map((grant) => grant.chatId),
        ],
      );
      if (removed.length > 0) {
        await repository.delete({
          organizationId: of.organizationId,
          accountId: of.accountId,
          id: In(removed.map((grant) => grant.id)),
        });
      }
      if (saved.length > 0) {
        // Each grant's bot alone, for every grant at once.
        await manager.query(
          `UPDATE whatsapp_chat_grant g
              SET "botId" = next."botId", "updatedAt" = now()
             FROM unnest($3::uuid[], $4::uuid[]) AS next(id, "botId")
            WHERE g.id = next.id AND g."organizationId" = $1 AND g."accountId" = $2`,
          [
            of.organizationId,
            of.accountId,
            saved.map((grant) => grant.id),
            saved.map((grant) => grant.botId),
          ],
        );
      }
      if (added.length > 0) {
        // In the same order as the lock: a chat with no row yet has none to
        // lock, and two changes allowing it wait on the unique key instead.
        const rows = [...added].sort((a, b) => (a.chatId < b.chatId ? -1 : 1));
        await repository
          .createQueryBuilder()
          .insert()
          .values(rows.map((grant) => this.mapper.toPersistence(grant)))
          .orUpdate(['botId', 'updatedAt'], ['accountId', 'chatId'])
          .execute();
      }
      return 'routed';
    });
  }
}

/** One write that adds to a number's grants at a time: a second waits here, then counts the first's. */
async function lockNewGrants(manager: EntityManager, of: WhatsappGrantsOf): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `whatsapp_chat_grant:${of.organizationId}:${of.accountId}`,
  ]);
}
