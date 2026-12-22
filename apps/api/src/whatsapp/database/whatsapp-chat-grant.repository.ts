import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { None, type Option, Some } from 'oxide.ts';
import { In, Repository } from 'typeorm';
import type { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import type { WhatsappRouteChanges } from '../domain/whatsapp-chat-route.policy';
import { WhatsappChatGrantMapper } from '../whatsapp-chat-grant.mapper';
import { WhatsappChatGrantOrmEntity } from './whatsapp-chat-grant.orm-entity';
import type {
  WhatsappChatGrantRepositoryPort,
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

  count(of: WhatsappGrantsOf): Promise<number> {
    return this.repository.countBy({
      organizationId: of.organizationId,
      accountId: of.accountId,
    });
  }

  async insert(grant: WhatsappChatGrantEntity): Promise<'inserted' | 'taken'> {
    const result = await this.repository
      .createQueryBuilder()
      .insert()
      .values(this.mapper.toPersistence(grant))
      .orIgnore()
      .returning(['id'])
      .execute();
    return (result.raw as unknown[]).length === 1 ? 'inserted' : 'taken';
  }

  async save(grant: WhatsappChatGrantEntity): Promise<void> {
    await this.repository.update(
      { id: grant.id, organizationId: grant.organizationId, accountId: grant.accountId },
      { botId: grant.botId, chatName: grant.chatName, stoppedAt: grant.stoppedAt },
    );
  }

  async delete(grant: WhatsappChatGrantEntity): Promise<void> {
    await this.repository.delete({
      id: grant.id,
      organizationId: grant.organizationId,
      accountId: grant.accountId,
    });
  }

  async route(of: WhatsappGrantsOf, changes: WhatsappRouteChanges): Promise<void> {
    const { delete: removed, save: saved, insert: added } = changes;
    if (removed.length + saved.length + added.length === 0) return;
    // At most WHATSAPP_ROUTE_CHATS_MAX rows in all.
    await this.repository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(WhatsappChatGrantOrmEntity);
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
        // What `save` writes, for every grant at once.
        await manager.query(
          `UPDATE whatsapp_chat_grant g
              SET "botId" = next."botId", "chatName" = next."chatName",
                  "stoppedAt" = next."stoppedAt", "updatedAt" = now()
             FROM unnest($3::uuid[], $4::uuid[], $5::varchar[], $6::timestamptz[])
               AS next(id, "botId", "chatName", "stoppedAt")
            WHERE g.id = next.id AND g."organizationId" = $1 AND g."accountId" = $2`,
          [
            of.organizationId,
            of.accountId,
            saved.map((grant) => grant.id),
            saved.map((grant) => grant.botId),
            saved.map((grant) => grant.chatName),
            saved.map((grant) => grant.stoppedAt),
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
    });
  }
}
