import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
  OutboxService,
} from '@oppenheimer/backend-ddd';
import type { InboxReportStatus, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import type { InboxReportEntity } from '../domain/inbox-report.entity';
import { InboxReportMapper } from './inbox-report.mapper';
import { InboxReportOrmEntity } from './inbox-report.orm-entity';
import type { InboxReportRepositoryPort } from './inbox-report.repository.port';

/** Newest first, the id breaking a tie so a page boundary is stable. */
const PAGE_ORDER: KeysetOrder = {
  key: '"report"."createdAt"',
  keyType: 'timestamptz',
  id: '"report"."id"',
  idType: 'uuid',
  direction: 'DESC',
};

/**
 * A workspace's reports. Every read names the workspace, so a report's id
 * alone never reaches another workspace's.
 */
@Injectable()
export class InboxReportRepository implements InboxReportRepositoryPort {
  constructor(
    @InjectRepository(InboxReportOrmEntity)
    private readonly repository: Repository<InboxReportOrmEntity>,
    private readonly mapper: InboxReportMapper,
    private readonly outbox: OutboxService,
  ) {}

  async insert(report: InboxReportEntity): Promise<void> {
    const record = this.mapper.toPersistence(report);
    await this.outbox.transaction(async (manager) => {
      await manager.getRepository(InboxReportOrmEntity).insert(record);
      await this.outbox.stageEvents(manager, report.domainEvents);
    });
    report.clearEvents();
  }

  async findOne(organizationId: OrganizationId, id: string): Promise<Option<InboxReportEntity>> {
    // PK_inbox_report.
    const record = await this.repository.findOne({ where: { id, organizationId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findPage(
    organizationId: OrganizationId,
    status: InboxReportStatus,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<InboxReportEntity>> {
    // IDX_inbox_report_org_status_created, scanned backwards from the cursor.
    const query = this.repository
      .createQueryBuilder('report')
      .where('report.organizationId = :organizationId AND report.status = :status', {
        organizationId,
        status,
      })
      .addSelect(`(${PAGE_ORDER.key})::text`, 'sortKey')
      .orderBy(PAGE_ORDER.key, 'DESC')
      .addOrderBy(PAGE_ORDER.id, 'DESC')
      // One more than asked for, so "is there another page" needs no count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(PAGE_ORDER, after);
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

  async saveAnswer(report: InboxReportEntity): Promise<boolean> {
    const saved = await this.outbox.transaction(async (manager) => {
      // PK_inbox_report; `status = 'open'` is what makes the answer the only one.
      const [, affected]: [unknown[], number] = await manager.query(
        `UPDATE inbox_report
            SET status = 'answered', answer = $1, "answeredByUserId" = $2, "answeredAt" = $3,
                "updatedAt" = $4
          WHERE id = $5 AND "organizationId" = $6 AND status = 'open'`,
        [
          report.answer,
          report.answeredByUserId,
          report.answeredAt,
          report.updatedAt,
          report.id,
          report.organizationId,
        ],
      );
      if (affected === 0) return false;
      await this.outbox.stageEvents(manager, report.domainEvents);
      return true;
    });
    if (saved) report.clearEvents();
    return saved;
  }
}
