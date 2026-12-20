import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type KeysetCursor,
  type KeysetOrder,
  keysetAfter,
  keysetPage,
  OutboxService,
} from '@oppenheimer/backend-ddd';
import { type BotFollowUpStatus, QUEUE_NAMES } from '@oppenheimer/shared';
import type { EntityManager, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { BotFollowUpMapper } from '../bot-follow-up.mapper';
import type { BotFollowUpEntity } from '../domain/bot-follow-up.entity';
import { FOLLOW_UP_JOB, type FollowUpJob } from '../domain/bot-follow-up.policy';
import { BotFollowUpOrmEntity } from './bot-follow-up.orm-entity';
import type { BotFollowUpPage, BotFollowUpRepositoryPort } from './bot-follow-up.repository.port';

const ACTIVE_CONDITION = 'UQ_bot_follow_up_active_condition';

/** A bot's follow-ups, newest first, `id` breaking a tie in `createdAt`. */
const PAGE_ORDER: KeysetOrder = {
  key: '"followUp"."createdAt"',
  keyType: 'timestamptz',
  id: '"followUp"."id"',
  idType: 'uuid',
  direction: 'DESC',
};

@Injectable()
export class BotFollowUpRepository implements BotFollowUpRepositoryPort {
  constructor(
    @InjectRepository(BotFollowUpOrmEntity)
    private readonly repository: Repository<BotFollowUpOrmEntity>,
    private readonly outbox: OutboxService,
    private readonly mapper: BotFollowUpMapper,
  ) {}

  async start(
    followUp: BotFollowUpEntity,
    job: FollowUpJob,
    correlationId: string | null,
  ): Promise<{ kind: 'started' } | { kind: 'existing'; followUp: BotFollowUpEntity }> {
    const existing = () =>
      this.findActive(followUp.organizationId, followUp.botId, followUp.conditionKey);
    const before = await existing();
    if (before) return { kind: 'existing', followUp: before };
    try {
      await this.outbox.transaction(async (manager) => {
        followUp.scheduled(job.at);
        await manager.insert(BotFollowUpOrmEntity, this.mapper.toPersistence(followUp));
        await this.stage(manager, job, correlationId);
      });
      return { kind: 'started' };
    } catch (error) {
      // Two promises of one condition at once: the other one stored first.
      if (!isUniqueViolation(error, ACTIVE_CONDITION)) throw error;
      const after = await existing();
      if (!after) throw error;
      return { kind: 'existing', followUp: after };
    }
  }

  async findOne(organizationId: string, followUpId: string): Promise<BotFollowUpEntity | null> {
    const record = await this.repository.findOne({ where: { organizationId, id: followUpId } });
    return record ? this.mapper.toDomain(record) : null;
  }

  async findActive(
    organizationId: string,
    botId: string,
    conditionKey: string,
  ): Promise<BotFollowUpEntity | null> {
    const record = await this.repository.findOne({
      where: { organizationId, botId, conditionKey, status: 'active' },
    });
    return record ? this.mapper.toDomain(record) : null;
  }

  async findForBot(
    organizationId: string,
    botId: string,
    limit: number,
  ): Promise<BotFollowUpEntity[]> {
    // IDX_bot_follow_up_bot; a bot holds a few rows a day, so the order by
    // status runs over that bot's rows alone.
    const records = await this.repository
      .createQueryBuilder('followUp')
      .where('followUp.organizationId = :organizationId AND followUp.botId = :botId', {
        organizationId,
        botId,
      })
      .orderBy(`CASE WHEN followUp.status = 'active' THEN 0 ELSE 1 END`, 'ASC')
      .addOrderBy('followUp.createdAt', 'DESC')
      .addOrderBy('followUp.id', 'DESC')
      .limit(limit)
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findPage(
    organizationId: string,
    botId: string,
    status: BotFollowUpStatus | undefined,
    limit: number,
    after?: KeysetCursor,
  ): Promise<BotFollowUpPage> {
    // IDX_bot_follow_up_bot, read backwards from the cursor; a bot holds a few
    // rows a day, so the status filter and the tie on id run over that bot's
    // rows alone.
    const filtered = () => {
      const query = this.repository
        .createQueryBuilder('followUp')
        .where('followUp.organizationId = :organizationId AND followUp.botId = :botId', {
          organizationId,
          botId,
        });
      if (status) query.andWhere('followUp.status = :status', { status });
      return query;
    };
    const query = filtered()
      .addSelect(`(${PAGE_ORDER.key})::text`, 'sortKey')
      .orderBy(PAGE_ORDER.key, 'DESC')
      .addOrderBy(PAGE_ORDER.id, 'DESC')
      // One more than asked for, so "is there another page" needs no count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(PAGE_ORDER, after);
      query.andWhere(predicate.sql, predicate.params);
    }
    const [{ entities, raw }, total] = await Promise.all([
      query.getRawAndEntities<{ sortKey: string }>(),
      filtered().getCount(),
    ]);
    const page = keysetPage(
      entities.map((record, index) => ({ record, sortKey: String(raw[index]?.sortKey) })),
      limit,
      (row) => ({ key: row.sortKey, id: row.record.id }),
    );
    return {
      items: page.items.map((row) => this.mapper.toDomain(row.record)),
      next: page.next,
      total,
    };
  }

  async write(
    followUp: BotFollowUpEntity,
    job: FollowUpJob | null,
    correlationId: string | null,
  ): Promise<boolean> {
    const won = await this.outbox.transaction(async (manager) => {
      const { id, version, createdAt, ...changes } = this.mapper.toPersistence(followUp);
      const result = await manager
        .createQueryBuilder()
        .update(BotFollowUpOrmEntity)
        .set({
          ...changes,
          version: () => '"version" + 1',
        } as QueryDeepPartialEntity<BotFollowUpOrmEntity>)
        .where('id = :id AND "organizationId" = :organizationId AND version = :version', {
          id,
          organizationId: followUp.organizationId,
          version,
        })
        .execute();
      if (result.affected !== 1) return false;
      if (job) await this.stage(manager, job, correlationId);
      return true;
    });
    if (won) followUp.markVersionWritten();
    return won;
  }

  private stage(
    manager: EntityManager,
    job: FollowUpJob,
    correlationId: string | null,
  ): Promise<void> {
    return this.outbox.stageJob(manager, {
      queue: QUEUE_NAMES.BOT_CHECK_BACKS,
      jobName: FOLLOW_UP_JOB,
      payload: this.mapper.toJobPayload(job),
      reason: `follow-up ${job.followUpId}: ${job.kind} after look ${job.step}`,
      aggregateId: job.followUpId,
      correlationId,
      availableAt: job.at,
    });
  }
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const own = error as { code?: string; constraint?: string };
  const driver = (error as { driverError?: typeof own }).driverError ?? own;
  return driver.code === '23505' && driver.constraint === constraint;
}
