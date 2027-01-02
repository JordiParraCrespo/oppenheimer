import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
  OutboxService,
} from '@oppenheimer/backend-ddd';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import {
  type BotApprovalStatus,
  type BotId,
  type OrganizationId,
  QUEUE_NAMES,
} from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import type { EntityManager } from 'typeorm';
import { IsNull, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { BotResource } from '../../bots/bots.resource';
import { type ListPage, type ListPageRequest, readListPage } from '../../config/list-page';
import { BotsChatToolGrantsFullError } from '../application/bots-chat-errors.factory';
import type { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { BotApprovalMapper } from './bot-approval.mapper';
import { BotApprovalOrmEntity } from './bot-approval.orm-entity';
import type {
  BotApprovalEffects,
  BotApprovalRepositoryPort,
  NamedBotApproval,
} from './bot-approval.repository.port';
import { recordDecisionWithin } from './bot-ledger.repository';
import { lockBot } from './bot-lock.repository';
import { BotMessageWriteRepository } from './bot-message-write.repository';
import { BotToolPermissionMapper } from './bot-tool-permission.mapper';
import { insertGrantWithin, upsertDecisionWithin } from './bot-tool-permission.repository';
import { BotTurnMapper } from './bot-turn.mapper';
import { enqueueWithin, waitingCardWithin } from './bot-turn.repository';

/** The job that carries out an approved call; its payload is `{ approvalId, by }`. */
export const RUN_APPROVED_CALL_JOB = 'run-approved-call';

/** Approvals newest first: a bot's by `IDX_bot_approval_bot`, a workspace's by `IDX_bot_approval_org_status`, read backwards. */
const BOT_PAGE_ORDER: KeysetOrder = {
  key: '"approval"."createdAt"',
  keyType: 'timestamptz',
  id: '"approval"."id"',
  idType: 'uuid',
  direction: 'DESC',
};

/** The insert broke `UQ_bot_approval_pending`: the bot already has a card waiting. */
function isPendingTaken(error: unknown): boolean {
  return uniqueViolationOf(error) === 'UQ_bot_approval_pending';
}

@Injectable()
export class BotApprovalRepository
  extends ScopedRepositoryBase<BotApprovalOrmEntity>
  implements BotApprovalRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'approval';

  constructor(
    @InjectRepository(BotApprovalOrmEntity)
    protected readonly repository: Repository<BotApprovalOrmEntity>,
    private readonly mapper: BotApprovalMapper,
    private readonly outbox: OutboxService,
    private readonly turns: BotTurnMapper,
    private readonly messages: BotMessageWriteRepository,
    private readonly permissions: BotToolPermissionMapper,
  ) {
    super();
  }

  async insertPending(approval: BotApprovalEntity): Promise<'inserted' | { waiting: string }> {
    try {
      const waiting = await this.outbox.transaction(async (manager) => {
        await lockBot(manager, approval);
        const summary = await waitingCardWithin(manager, approval.organizationId, approval.botId);
        if (summary !== null) return summary;
        // The jsonb input is a plain object; TypeORM's partial type cannot see that.
        await manager
          .getRepository(BotApprovalOrmEntity)
          .insert(
            this.mapper.toPersistence(approval) as QueryDeepPartialEntity<BotApprovalOrmEntity>,
          );
        await this.outbox.stageEvents(manager, approval.domainEvents);
        return null;
      });
      if (waiting !== null) return { waiting };
      approval.clearEvents();
      approval.markPersisted();
      return 'inserted';
    } catch (error) {
      if (isPendingTaken(error)) return { waiting: approval.summary };
      throw error;
    }
  }

  async findOne(
    scope: AccessScope,
    botId: BotId,
    approvalId: string,
  ): Promise<Option<BotApprovalEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('approval.botId = :botId AND approval.id = :approvalId', { botId, approvalId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findForRun(approvalId: string): Promise<Option<BotApprovalEntity>> {
    const record = await this.repository.findOne({ where: { id: approvalId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findPending(
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<Option<BotApprovalEntity>> {
    // UQ_bot_approval_pending.
    const record = await this.repository.findOne({
      where: { organizationId, botId, status: 'pending' },
    });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findForBot(
    scope: AccessScope,
    botId: BotId,
    status: BotApprovalStatus | undefined,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<BotApprovalEntity>> {
    // IDX_bot_approval_bot, read backwards from the cursor.
    const query = this.scopedQuery(scope)
      .andWhere('approval.botId = :botId', { botId })
      .addSelect(`(${BOT_PAGE_ORDER.key})::text`, 'sortKey')
      .orderBy(BOT_PAGE_ORDER.key, 'DESC')
      .addOrderBy(BOT_PAGE_ORDER.id, 'DESC')
      // One more than asked for, so "is there another page" needs no count.
      .limit(limit + 1);
    if (status) query.andWhere('approval.status = :status', { status });
    if (after) {
      const predicate = keysetAfter(BOT_PAGE_ORDER, after);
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

  async findInWorkspace(
    scope: AccessScope,
    status: BotApprovalStatus,
    limit: number | null,
  ): Promise<BotApprovalEntity[]> {
    // IDX_bot_approval_org_status, read backwards.
    const query = this.scopedQuery(scope)
      .andWhere('approval.status = :status', { status })
      .orderBy('approval.createdAt', 'DESC')
      .addOrderBy('approval.id', 'DESC');
    if (limit !== null) query.take(limit);
    const records = await query.getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  findWorkspacePage(
    scope: AccessScope,
    status: BotApprovalStatus,
    page: ListPageRequest,
  ): Promise<ListPage<NamedBotApproval>> {
    // IDX_bot_approval_org_status, read backwards; the bot by PK_bot, so an
    // approval whose bot is gone is out of the rows and of the total alike.
    const query = this.scopedQuery(scope)
      .andWhere('approval.status = :status', { status })
      .innerJoin(
        'bot',
        'bot',
        'bot."organizationId" = approval."organizationId" AND bot.id = approval."botId"',
      )
      .addSelect('bot.name', 'botName');
    return readListPage(query, BOT_PAGE_ORDER, page, (record, raw) => ({
      approval: this.mapper.toDomain(record),
      botName: String(raw.botName),
    }));
  }

  async findPendingBotIds(scope: AccessScope): Promise<string[]> {
    // IDX_bot_approval_org_status, read backwards; UQ_bot_approval_pending: one
    // pending card per bot at most.
    const rows: { botId: BotId }[] = await this.scopedQuery(scope)
      .select('approval.botId', 'botId')
      .andWhere(`approval.status = 'pending'`)
      .orderBy('approval.createdAt', 'DESC')
      .addOrderBy('approval.id', 'DESC')
      .getRawMany();
    return rows.map((row) => row.botId);
  }

  async startCall(approval: BotApprovalEntity, at: Date): Promise<boolean> {
    const result = await this.repository.update(
      {
        id: approval.id,
        organizationId: approval.organizationId,
        status: 'approved',
        result: IsNull(),
        callStartedAt: IsNull(),
      },
      { callStartedAt: at },
    );
    if (result.affected !== 1) return false;
    approval.holdCall(at);
    return true;
  }

  saveTransition(
    approval: BotApprovalEntity,
    effects: BotApprovalEffects = {},
    correlationId: string | null = null,
  ): Promise<boolean> {
    return this.outbox.transaction(async (manager) => {
      const update = manager
        .createQueryBuilder()
        .update(BotApprovalOrmEntity)
        .set({
          status: approval.status,
          // The mapper's, so a tool's words are cleaned for Postgres the way an insert's are (#728).
          result: this.mapper.toPersistence(approval).result,
          sessionId: approval.sessionId,
          note: approval.note,
          decidedByUserId: approval.decidedByUserId,
          decidedWithScopes: approval.decidedWithScopes ? [...approval.decidedWithScopes] : null,
          decidedAt: approval.decidedAt,
          reach: approval.reach,
        })
        .where('id = :id AND "organizationId" = :organizationId AND "status" = :at', {
          id: approval.id,
          organizationId: approval.organizationId,
          at: approval.statusAtLoad,
        });
      // An approved call's result is written once: a retried job finds it there and stops.
      // Nor by a worker that does not hold the claim on its write: the one that does may have sent it.
      if (approval.statusAtLoad === 'approved') {
        update
          .andWhere('"result" IS NULL')
          .andWhere('"callStartedAt" IS NOT DISTINCT FROM :held', { held: approval.callStartedAt });
      }
      const result = await update.execute();
      if (result.affected !== 1) return false;
      // The ledger keeps how it ended, with the move, past a cleared chat.
      await recordDecisionWithin(manager, 'approval', approval);
      await this.outbox.stageEvents(manager, approval.domainEvents);
      approval.clearEvents();
      approval.markPersisted();
      if (effects.standing) await this.writeStanding(manager, effects.standing);
      if (effects.continuation) {
        const { turn, opening } = effects.continuation;
        await enqueueWithin(
          manager,
          this.outbox,
          this.turns,
          this.messages,
          turn,
          opening,
          correlationId,
        );
      }
      if (effects.line) await this.messages.insertWithin(manager, effects.line);
      if (effects.runCall) {
        await this.outbox.stageJob(manager, {
          queue: QUEUE_NAMES.BOT_APPROVALS,
          jobName: RUN_APPROVED_CALL_JOB,
          payload: { approvalId: approval.id, by: effects.runCall.by },
          reason: `bot ${approval.botId}: approval ${approval.id} was approved`,
          aggregateId: approval.id,
          correlationId,
        });
      }
      return true;
    });
  }

  /** A grant past the cap throws, so the whole decision rolls back and the card stays open. */
  private async writeStanding(
    manager: EntityManager,
    { permission, maxGrants }: NonNullable<BotApprovalEffects['standing']>,
  ): Promise<void> {
    const record = this.permissions.toPersistence(permission);
    if (!permission.subject) {
      // The bot's row before the tool's, as a group's choice locks them: the other way round the two could wait on each other.
      await lockBot(manager, permission);
      await upsertDecisionWithin(manager, record);
      return;
    }
    if ((await insertGrantWithin(manager, record, maxGrants)) === 'full') {
      throw new BotsChatToolGrantsFullError();
    }
  }
}
