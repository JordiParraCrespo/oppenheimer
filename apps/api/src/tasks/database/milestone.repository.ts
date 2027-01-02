import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { Clock, likeContains } from '@oppenheimer/backend-core';
import {
  type KeysetCursor,
  type KeysetOrder,
  keysetAfter,
  keysetPage,
  OutboxService,
  uniqueViolationOf,
} from '@oppenheimer/backend-ddd';
import type { OrganizationId, ProjectId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, Repository, type WhereExpressionBuilder } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { MilestoneEntity } from '../domain/milestone.entity';
import { TaskResource } from '../tasks.resource';
import { MilestoneMapper } from './milestone.mapper';
import { MilestoneOrmEntity } from './milestone.orm-entity';
import type {
  MilestoneInsertOutcome,
  MilestoneListFilter,
  MilestoneListPage,
  MilestoneProgress,
  MilestoneRepositoryPort,
  MilestoneWriteOutcome,
} from './milestone.repository.port';
import { PlanEventMapper } from './plan-event.mapper';
import { PlanEventOrmEntity } from './plan-event.orm-entity';

const IDEMPOTENCY_CONSTRAINT = 'UQ_milestone_idempotency_key';

/** Oldest first, on `(createdAt, id)`: unique, so a page boundary never skips or repeats a row. */
const MILESTONE_ORDER: KeysetOrder = {
  key: '"milestone"."createdAt"',
  keyType: 'timestamptz',
  id: '"milestone"."id"',
  idType: 'uuid',
  direction: 'ASC',
};

/** The row no longer holds the version the writer named; thrown to roll the write back. */
class VersionConflict extends Error {}

/** Milestones are read under the board's resource: they group tasks and have no access of their own. */
@Injectable()
export class MilestoneRepository
  extends ScopedRepositoryBase<MilestoneOrmEntity>
  implements MilestoneRepositoryPort
{
  protected readonly resource = TaskResource;
  protected readonly alias = 'milestone';

  constructor(
    @InjectRepository(MilestoneOrmEntity)
    protected readonly repository: Repository<MilestoneOrmEntity>,
    private readonly mapper: MilestoneMapper,
    private readonly events: PlanEventMapper,
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
  ) {
    super();
  }

  async findAll(scope: AccessScope, filter: { projectId?: ProjectId }): Promise<MilestoneEntity[]> {
    const query = this.scopedQuery(scope).orderBy('milestone.createdAt').addOrderBy('milestone.id');
    if (filter.projectId) query.andWhere('milestone.projectId = :projectId', filter);
    return (await query.getMany()).map((record) => this.mapper.toDomain(record));
  }

  async findPage(
    scope: AccessScope,
    filter: MilestoneListFilter,
    limit: number,
    after?: KeysetCursor,
  ): Promise<MilestoneListPage> {
    const query = this.scopedQuery(scope);
    if (filter.projectId) {
      query.andWhere('milestone.projectId = :projectId', { projectId: filter.projectId });
    }
    if (filter.projectIds) {
      query.andWhere('milestone.projectId IN (:...projectIds)', {
        projectIds: [...filter.projectIds],
      });
    }
    if (filter.q)
      query.andWhere('milestone.name ILIKE :pattern', { pattern: likeContains(filter.q) });
    const total = await query.clone().getCount();
    query
      .addSelect(`(${MILESTONE_ORDER.key})::text`, 'sortKey')
      .orderBy(MILESTONE_ORDER.key, MILESTONE_ORDER.direction)
      .addOrderBy(MILESTONE_ORDER.id, MILESTONE_ORDER.direction)
      // One more than asked for, so "is there another page" needs no second count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(MILESTONE_ORDER, after);
      query.andWhere(predicate.sql, predicate.params);
    }
    const { entities, raw } = await query.getRawAndEntities<{ sortKey: string }>();
    const page = keysetPage(
      entities.map((record, index) => ({ record, sortKey: String(raw[index]?.sortKey) })),
      limit,
      (row) => ({ key: row.sortKey, id: row.record.id }),
    );
    const records = page.items.map((row) => row.record);
    const progress = await this.progressByMilestone(records);
    return {
      items: records.map((record) => ({
        milestone: this.mapper.toDomain(record),
        progress: progress.get(record.id) ?? { done: 0, total: 0 },
      })),
      total,
      next: page.next,
    };
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<MilestoneEntity>> {
    const record = await this.scopedQuery(scope).andWhere('milestone.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async progressOf(milestone: MilestoneEntity): Promise<MilestoneProgress> {
    return (await this.progressByMilestone([milestone])).get(milestone.id) ?? { done: 0, total: 0 };
  }

  async insert(milestone: MilestoneEntity): Promise<MilestoneInsertOutcome> {
    try {
      await this.writing(milestone, async (manager) => {
        await manager
          .getRepository(MilestoneOrmEntity)
          .insert(this.mapper.toPersistence(milestone));
      });
      return 'inserted';
    } catch (error) {
      if (!milestone.idempotencyKey || uniqueViolationOf(error) !== IDEMPOTENCY_CONSTRAINT) {
        throw error;
      }
      const existing = await this.repository.findOne({
        select: { id: true },
        where: {
          organizationId: milestone.organizationId,
          idempotencyKey: milestone.idempotencyKey,
        },
      });
      if (!existing) throw error;
      return { existingId: existing.id };
    }
  }

  async save(milestone: MilestoneEntity): Promise<MilestoneWriteOutcome> {
    return this.versioned(milestone, async (manager) => {
      const query = manager
        .createQueryBuilder()
        .update(MilestoneOrmEntity)
        .set({
          name: milestone.name,
          startDate: milestone.startDate,
          targetDate: milestone.targetDate,
          projectId: milestone.projectId,
          version: () => 'version + 1',
        });
      return this.whereOwnRow(
        query,
        milestone,
        milestone.expectedVersion ?? milestone.version,
      ).execute();
    });
  }

  async delete(milestone: MilestoneEntity): Promise<MilestoneWriteOutcome> {
    milestone.remove(this.clock.now().toDate());
    return this.versioned(milestone, (manager) =>
      this.whereOwnRow(
        manager.createQueryBuilder().delete().from(MilestoneOrmEntity),
        milestone,
      ).execute(),
    );
  }

  /** A write that must touch exactly the milestone's row, at the version the writer named. */
  private async versioned(
    milestone: MilestoneEntity,
    write: (manager: EntityManager) => Promise<{ affected?: number | null }>,
  ): Promise<MilestoneWriteOutcome> {
    try {
      await this.writing(milestone, async (manager) => {
        if ((await write(manager)).affected !== 1) throw new VersionConflict();
      });
      return 'saved';
    } catch (error) {
      if (error instanceof VersionConflict) return 'version-conflict';
      throw error;
    }
  }

  private whereOwnRow<Q extends WhereExpressionBuilder>(
    query: Q,
    milestone: MilestoneEntity,
    expected: number | null = milestone.expectedVersion,
  ): Q {
    query.where('id = :id AND "organizationId" = :organizationId', {
      id: milestone.id,
      organizationId: milestone.organizationId,
    });
    if (expected !== null) query.andWhere('version = :expected', { expected });
    return query;
  }

  /** The write, the changes it logs and the events it owes, in one transaction. */
  private async writing(
    milestone: MilestoneEntity,
    work: (manager: EntityManager) => Promise<void>,
  ): Promise<void> {
    try {
      await this.outbox.transaction(async (manager) => {
        await work(manager);
        const subject = {
          organizationId: milestone.organizationId,
          type: 'milestone' as const,
          id: milestone.id,
        };
        const records = milestone.changesToLog.map((change) =>
          this.events.toRecord(subject, change),
        );
        if (records.length > 0) {
          await manager
            .getRepository(PlanEventOrmEntity)
            // `QueryDeepPartialEntity` cannot represent free-form jsonb; see RoleRepository.
            .insert(records as QueryDeepPartialEntity<PlanEventOrmEntity>[]);
        }
        await this.outbox.stageEvents(manager, milestone.domainEvents);
      });
    } finally {
      milestone.clearEvents();
      milestone.clearChanges();
    }
  }

  /** Counted from milestones the caller already reached; served by `IDX_task_milestone`. */
  private async progressByMilestone(
    milestones: readonly { id: string; organizationId: OrganizationId }[],
  ): Promise<Map<string, MilestoneProgress>> {
    const byMilestone = new Map<string, MilestoneProgress>();
    if (milestones.length === 0) return byMilestone;
    const rows: { milestoneId: string; done: string; total: string }[] =
      await this.repository.query(
        `SELECT "milestoneId", count(*) FILTER (WHERE status = 'done') AS done, count(*) AS total
         FROM task
        WHERE ("organizationId", "milestoneId") IN (SELECT * FROM unnest($1::uuid[], $2::uuid[]))
        GROUP BY "milestoneId"`,
        [
          milestones.map((milestone) => milestone.organizationId),
          milestones.map((milestone) => milestone.id),
        ],
      );
    for (const row of rows) {
      byMilestone.set(row.milestoneId, { done: Number(row.done), total: Number(row.total) });
    }
    return byMilestone;
  }
}
