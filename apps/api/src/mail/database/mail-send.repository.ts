import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
} from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import { LessThanOrEqual, Repository } from 'typeorm';
import type { MailSendEntity } from '../domain/mail-send.entity';
import { MailResource } from '../mail.resource';
import { MailSendMapper } from './mail-send.mapper';
import { MailSendOrmEntity } from './mail-send.orm-entity';
import type { MailSendClaimOutcome, MailSendRepositoryPort } from './mail-send.repository.port';

/** The caller's waiting sends, soonest first: `IDX_mail_send_due`'s column, then the id. */
const SCHEDULED_ORDER: KeysetOrder = {
  key: '"send"."scheduledFor"',
  keyType: 'timestamptz',
  id: '"send"."id"',
  idType: 'uuid',
  direction: 'ASC',
};

@Injectable()
export class MailSendRepository
  extends ScopedRepositoryBase<MailSendOrmEntity>
  implements MailSendRepositoryPort
{
  protected readonly resource = MailResource;
  protected readonly alias = 'send';

  constructor(
    @InjectRepository(MailSendOrmEntity)
    protected readonly repository: Repository<MailSendOrmEntity>,
    private readonly mapper: MailSendMapper,
  ) {
    super();
  }

  async findByApproval(approvalId: string): Promise<Option<MailSendEntity>> {
    const record = await this.repository.findOne({ where: { approvalId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async claim(send: MailSendEntity): Promise<boolean> {
    // `ON CONFLICT DO NOTHING ... RETURNING id`: a row back means this claim won.
    const result = await this.repository
      .createQueryBuilder()
      .insert()
      .values(this.mapper.toPersistence(send))
      .orIgnore()
      .returning(['id'])
      .execute();
    return Array.isArray(result.raw) && result.raw.length === 1;
  }

  async claimUnderCap(
    send: MailSendEntity,
    since: Date,
    cap: number,
  ): Promise<MailSendClaimOutcome> {
    return this.repository.manager.transaction(async (manager) => {
      // One account's sends queue here; other accounts never wait on it.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `mail_send:${send.connectionId}`,
      ]);
      const sentInWindow = await sentSince(
        manager.getRepository(MailSendOrmEntity),
        send.connectionId,
        since,
      );
      if (sentInWindow >= cap) return { outcome: 'over_cap', sentInWindow };
      const result = await manager
        .createQueryBuilder()
        .insert()
        .into(MailSendOrmEntity)
        .values(this.mapper.toPersistence(send))
        .orIgnore()
        .returning(['id'])
        .execute();
      return Array.isArray(result.raw) && result.raw.length === 1
        ? { outcome: 'claimed' }
        : { outcome: 'taken' };
    });
  }

  async saveOutcome(send: MailSendEntity): Promise<void> {
    const { id, organizationId, status, plan, gmailMessageId, gmailThreadId, sentAt } =
      this.mapper.toPersistence(send);
    await this.repository.update(
      { id, organizationId, status: 'sending' },
      { status, plan, gmailMessageId, gmailThreadId, sentAt },
    );
  }

  async findDue(now: Date, limit: number): Promise<MailSendEntity[]> {
    const records = await this.repository.find({
      where: { status: 'scheduled', scheduledFor: LessThanOrEqual(now) },
      order: { scheduledFor: 'ASC', id: 'ASC' },
      take: limit,
    });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async claimDueUnderCap(
    send: MailSendEntity,
    since: Date,
    cap: number,
  ): Promise<MailSendClaimOutcome> {
    return this.repository.manager.transaction(async (manager) => {
      // The same queue as an immediate send's: the two never both pass at the cap.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `mail_send:${send.connectionId}`,
      ]);
      const repository = manager.getRepository(MailSendOrmEntity);
      const sentInWindow = await sentSince(repository, send.connectionId, since, send.id);
      const overCap = sentInWindow >= cap;
      const result = await repository.update(
        { id: send.id, status: 'scheduled' },
        overCap ? { status: 'failed', plan: null } : { status: 'sending' },
      );
      if (result.affected !== 1) return { outcome: 'taken' };
      return overCap ? { outcome: 'over_cap', sentInWindow } : { outcome: 'claimed' };
    });
  }

  async cancelOwn(scope: AccessScope, id: string): Promise<boolean> {
    if (!scope.organizationId) return false;
    const result = await this.repository.update(
      {
        id,
        organizationId: scope.organizationId,
        userId: scope.userId,
        status: 'scheduled',
      },
      { status: 'cancelled', plan: null },
    );
    return result.affected === 1;
  }

  async findScheduledOwn(
    scope: AccessScope,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<MailSendEntity>> {
    const query = this.scopedQuery(scope)
      .andWhere('send.userId = :userId', { userId: scope.userId })
      .andWhere(`send.status = 'scheduled'`)
      .addSelect(`(${SCHEDULED_ORDER.key})::text`, 'sortKey')
      .orderBy(SCHEDULED_ORDER.key, 'ASC')
      .addOrderBy(SCHEDULED_ORDER.id, 'ASC')
      // One more than asked for, so "is there another page" needs no count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(SCHEDULED_ORDER, after);
      query.andWhere(predicate.sql, predicate.params);
    }
    const { entities, raw } = await query.getRawAndEntities<{ sortKey: string }>();
    const page = keysetPage(
      entities.map((record, index) => ({ record, sortKey: String(raw[index]?.sortKey) })),
      limit,
      (row) => ({ key: row.sortKey, id: row.record.id }),
    );
    return { items: page.items.map((row) => this.mapper.toDomain(row.record)), next: page.next };
  }

  async findRecentOwn(scope: AccessScope, limit: number): Promise<MailSendEntity[]> {
    const records = await this.scopedQuery(scope)
      .andWhere('send.userId = :userId', { userId: scope.userId })
      // Every change of state moves `updatedAt`: a send scheduled weeks ago lists when it goes.
      .orderBy('send.updatedAt', 'DESC')
      .addOrderBy('send.id', 'DESC')
      .take(limit)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }
}

/**
 * Sends from one account that went since a moment, by when each went: a sent
 * one by its `sentAt`, one still `sending` by its `updatedAt` (its claim, or
 * when it was left unconfirmed), so a send scheduled days ago counts on the
 * day it goes. None from an account that was removed: no row names it any more.
 */
async function sentSince(
  repository: Repository<MailSendOrmEntity>,
  connectionId: string | null,
  since: Date,
  excludingId?: string,
): Promise<number> {
  if (connectionId === null) return 0;
  const query = repository
    .createQueryBuilder('send')
    .where('send.connectionId = :connectionId', { connectionId })
    .andWhere(
      `((send.status = 'sent' AND send.sentAt > :since) OR (send.status = 'sending' AND send.updatedAt > :since))`,
      { since },
    );
  if (excludingId) query.andWhere('send.id != :excludingId', { excludingId });
  return query.getCount();
}
