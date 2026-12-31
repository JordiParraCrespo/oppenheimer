import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import type {
  BotId,
  BotPlanWatchScope,
  OrganizationId,
  ProjectId,
  SessionId,
} from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, type FindOptionsWhere, In, type Repository } from 'typeorm';
import { BotResource } from '../../../../bots/bots.resource';
import type { BotSubscriptionEntity } from '../domain/subscriptions/bot-subscription.entity';
import { BotSubscriptionMapper } from './bot-subscription.mapper';
import { BotSubscriptionOrmEntity } from './bot-subscription.orm-entity';
import type { BotSubscriptionRepositoryPort } from './bot-subscription.repository.port';

/**
 * What subscribing again sets, whatever is followed: from which turn, why
 * (kept when the bot gives no new reason), under which scopes and time zone.
 * Each kind's upsert adds what only it holds.
 */
const RESUBSCRIBED = `"originTurnId" = EXCLUDED."originTurnId",
             "purpose" = COALESCE(EXCLUDED."purpose", s."purpose"),
             "credentialScopes" = EXCLUDED."credentialScopes",
             "timeZone" = EXCLUDED."timeZone"`;

/** Every write of an existing subscription moves its version. */
const VERSIONED = `"version" = s."version" + 1,
             "updatedAt" = now()`;

/** The scopes as the `jsonb` parameter: null for a browser session's turn. */
function scopesParam(record: BotSubscriptionOrmEntity): string | null {
  return record.credentialScopes === null ? null : JSON.stringify(record.credentialScopes);
}

@Injectable()
export class BotSubscriptionRepository
  extends ScopedRepositoryBase<BotSubscriptionOrmEntity>
  implements BotSubscriptionRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'subscription';

  constructor(
    @InjectRepository(BotSubscriptionOrmEntity)
    protected readonly repository: Repository<BotSubscriptionOrmEntity>,
    private readonly mapper: BotSubscriptionMapper,
  ) {
    super();
  }

  subscribe(
    subscription: BotSubscriptionEntity,
    max: number,
  ): Promise<BotSubscriptionEntity | 'full'> {
    return this.repository.manager.transaction(async (manager) => {
      // The bot's own lock: of two watches at the cap's edge, the second counts the first.
      await manager.query(
        `SELECT 1 FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
        [subscription.organizationId, subscription.botId],
      );
      const { held, follows } = await this.heldBeside(manager, subscription);
      // Watching one again is not a new one.
      if (!follows && held >= max) return 'full';
      if (subscription.resourceKind === 'pull_request')
        return this.subscribePullRequest(manager, subscription);
      if (subscription.plan) return this.subscribePlan(manager, subscription);
      return this.subscribeSession(manager, subscription);
    });
  }

  /** How many subscriptions the bot has, and whether one of them follows what this one does. */
  private async heldBeside(
    manager: EntityManager,
    subscription: BotSubscriptionEntity,
  ): Promise<{ held: number; follows: boolean }> {
    const record = this.mapper.toPersistence(subscription);
    // UQ_bot_subscription_bot_resource; a bot follows at most a few dozen.
    const [row]: { held: number; follows: boolean }[] = await manager.query(
      `SELECT count(*)::int AS held,
              coalesce(bool_or("resourceKind" = $3 AND "resourceId" IS NOT DISTINCT FROM $4::uuid
                AND "githubRepoId" IS NOT DISTINCT FROM $5::bigint
                AND "pullNumber" IS NOT DISTINCT FROM $6::int), false) AS follows
         FROM bot_subscription WHERE "organizationId" = $1 AND "botId" = $2`,
      [
        record.organizationId,
        record.botId,
        record.resourceKind,
        record.resourceId,
        record.githubRepoId,
        record.pullNumber,
      ],
    );
    return row;
  }

  private async subscribeSession(
    manager: EntityManager,
    subscription: BotSubscriptionEntity,
  ): Promise<BotSubscriptionEntity> {
    const record = this.mapper.toPersistence(subscription);
    // UQ_bot_subscription_bot_resource. A second subscribe replaces what is
    // followed and why, and keeps the id, the newest wake recorded (the newer
    // of the two) and the count, so subscribing again never resets the wake
    // limit or re-wakes for a state already told. An INSERT answers its rows.
    const rows: BotSubscriptionOrmEntity[] = await manager.query(
      `INSERT INTO bot_subscription AS s
         ("id", "organizationId", "botId", "resourceKind", "resourceId", "originTurnId", "purpose",
          "until", "watchedTurn", "credentialScopes", "timeZone", "lastTurn", "lastState")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT ("organizationId", "botId", "resourceKind", "resourceId") DO UPDATE
         SET ${RESUBSCRIBED},
             "until" = EXCLUDED."until",
             "watchedTurn" = EXCLUDED."watchedTurn",
             "lastTurn" = CASE WHEN s."lastTurn" IS NULL OR EXCLUDED."lastTurn" > s."lastTurn"
                               THEN COALESCE(EXCLUDED."lastTurn", s."lastTurn") ELSE s."lastTurn" END,
             "lastState" = CASE WHEN s."lastTurn" IS NULL OR EXCLUDED."lastTurn" > s."lastTurn"
                                THEN COALESCE(EXCLUDED."lastState", s."lastState") ELSE s."lastState" END,
             ${VERSIONED}
       RETURNING *`,
      [
        record.id,
        record.organizationId,
        record.botId,
        record.resourceKind,
        record.resourceId,
        record.originTurnId,
        record.purpose,
        record.until,
        record.watchedTurn,
        scopesParam(record),
        record.timeZone,
        record.lastTurn,
        record.lastState,
      ],
    );
    return this.mapper.toDomain(this.repository.create(rows[0]));
  }

  /**
   * UQ_bot_subscription_bot_pull_request. Watching again replaces why and
   * from which turn, and keeps the id and the wake count, so it never resets
   * the wake limit; the name is refreshed, since the bot just read it.
   */
  private async subscribePullRequest(
    manager: EntityManager,
    subscription: BotSubscriptionEntity,
  ): Promise<BotSubscriptionEntity> {
    const record = this.mapper.toPersistence(subscription);
    const rows: BotSubscriptionOrmEntity[] = await manager.query(
      `INSERT INTO bot_subscription AS s
         ("id", "organizationId", "botId", "resourceKind", "githubRepoId", "pullNumber",
          "repositoryFullName", "originTurnId", "purpose", "until", "credentialScopes", "timeZone")
       VALUES ($1, $2, $3, 'pull_request', $4, $5, $6, $7, $8, 'closed', $9, $10)
       ON CONFLICT ("organizationId", "botId", "githubRepoId", "pullNumber")
         WHERE "resourceKind" = 'pull_request' DO UPDATE
         SET "repositoryFullName" = EXCLUDED."repositoryFullName",
             ${RESUBSCRIBED},
             ${VERSIONED}
       RETURNING *`,
      [
        record.id,
        record.organizationId,
        record.botId,
        record.githubRepoId,
        record.pullNumber,
        record.repositoryFullName,
        record.originTurnId,
        record.purpose,
        scopesParam(record),
        record.timeZone,
      ],
    );
    return this.mapper.toDomain(this.repository.create(rows[0]));
  }

  /**
   * UQ_bot_subscription_bot_resource. Watching again replaces the changes
   * followed and why, and keeps the id and the wake count.
   */
  private async subscribePlan(
    manager: EntityManager,
    subscription: BotSubscriptionEntity,
  ): Promise<BotSubscriptionEntity> {
    const record = this.mapper.toPersistence(subscription);
    const rows: BotSubscriptionOrmEntity[] = await manager.query(
      `INSERT INTO bot_subscription AS s
         ("id", "organizationId", "botId", "resourceKind", "resourceId", "taskEvents",
          "originTurnId", "purpose", "until", "credentialScopes", "timeZone")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'closed', $9, $10)
       ON CONFLICT ("organizationId", "botId", "resourceKind", "resourceId") DO UPDATE
         SET "taskEvents" = EXCLUDED."taskEvents",
             ${RESUBSCRIBED},
             ${VERSIONED}
       RETURNING *`,
      [
        record.id,
        record.organizationId,
        record.botId,
        record.resourceKind,
        record.resourceId,
        JSON.stringify(record.taskEvents ?? []),
        record.originTurnId,
        record.purpose,
        scopesParam(record),
        record.timeZone,
      ],
    );
    return this.mapper.toDomain(this.repository.create(rows[0]));
  }

  async findForWake(subscriptionId: string): Promise<Option<BotSubscriptionEntity>> {
    // PK_bot_subscription.
    const record = await this.repository.findOne({ where: { id: subscriptionId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findIdsForSession(organizationId: OrganizationId, sessionId: SessionId): Promise<string[]> {
    // IDX_bot_subscription_resource.
    const records = await this.repository.find({
      select: { id: true },
      where: { organizationId, resourceKind: 'session', resourceId: sessionId },
    });
    return records.map((record) => record.id);
  }

  async findIdsForPullRequest(
    organizationId: OrganizationId,
    githubRepoId: string,
    pullNumber: number,
  ): Promise<string[]> {
    // IDX_bot_subscription_pull_request.
    const records = await this.repository.find({
      select: { id: true },
      where: { organizationId, resourceKind: 'pull_request', githubRepoId, pullNumber },
    });
    return records.map((record) => record.id);
  }

  async findIdsForPlan(
    organizationId: OrganizationId,
    places: { projectIds: readonly ProjectId[]; milestoneIds: readonly string[] },
  ): Promise<string[]> {
    // IDX_bot_subscription_resource, once per kind; a change names one or two of each.
    const where: FindOptionsWhere<BotSubscriptionOrmEntity>[] = [];
    if (places.projectIds.length > 0) {
      where.push({
        organizationId,
        resourceKind: 'project',
        resourceId: In([...places.projectIds]),
      });
    }
    if (places.milestoneIds.length > 0) {
      where.push({
        organizationId,
        resourceKind: 'milestone',
        resourceId: In([...places.milestoneIds]),
      });
    }
    if (where.length === 0) return [];
    const records = await this.repository.find({ select: { id: true }, where });
    return records.map((record) => record.id);
  }

  async findForBot(
    organizationId: OrganizationId,
    botId: BotId,
    limit: number,
  ): Promise<BotSubscriptionEntity[]> {
    // UQ_bot_subscription_bot_resource; a bot follows at most a few dozen.
    const records = await this.repository.find({
      where: { organizationId, botId },
      order: { createdAt: 'ASC', id: 'ASC' },
      take: limit,
    });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async recordWake(subscription: BotSubscriptionEntity): Promise<boolean> {
    const record = this.mapper.toPersistence(subscription);
    const result = await this.repository.update(
      { id: record.id, version: subscription.versionAtLoad },
      {
        lastTurn: record.lastTurn,
        lastState: record.lastState,
        wakes: record.wakes,
        matches: record.matches,
        version: subscription.versionAtLoad + 1,
      },
    );
    const won = result.affected === 1;
    if (won) subscription.markPersisted();
    return won;
  }

  async claimWake(subscriptionId: string, limit: number): Promise<number | null> {
    // PK_bot_subscription. The count moves by itself, outside the version:
    // a wake taken is never a write another writer could undo.
    const [rows]: [{ wakes: number }[], number] = await this.repository.query(
      `UPDATE bot_subscription SET "wakes" = "wakes" + 1, "updatedAt" = now()
       WHERE "id" = $1 AND "wakes" < $2
       RETURNING "wakes"`,
      [subscriptionId, limit],
    );
    return rows[0]?.wakes ?? null;
  }

  async countWake(subscriptionId: string): Promise<void> {
    // PK_bot_subscription. Outside the version, as a claimed wake is.
    await this.repository.query(
      `UPDATE bot_subscription SET "wakes" = "wakes" + 1, "updatedAt" = now() WHERE "id" = $1`,
      [subscriptionId],
    );
  }

  async releaseWake(subscriptionId: string): Promise<void> {
    // PK_bot_subscription.
    await this.repository.query(
      `UPDATE bot_subscription SET "wakes" = "wakes" - 1, "updatedAt" = now()
       WHERE "id" = $1 AND "wakes" > 0`,
      [subscriptionId],
    );
  }

  async findForTerminalWatch(watchId: string): Promise<Option<BotSubscriptionEntity>> {
    // IDX_bot_subscription_terminal_watch: at most one subscription names a watch.
    const record = await this.repository.findOne({ where: { terminalWatchId: watchId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async attachTerminalWatch(
    subscriptionId: string,
    watch: { id: string; pattern: string },
  ): Promise<string | null> {
    // One statement: the watch it replaces is read in the same row lock, so
    // the caller removes exactly the watch nothing names any more.
    const rows: [{ previous: string | null }[], number] = await this.repository.query(
      `UPDATE bot_subscription AS s
          SET "terminalWatchId" = $2, "pattern" = $3, "matches" = 0,
              "version" = s."version" + 1, "updatedAt" = now()
         FROM (SELECT id, "terminalWatchId" AS previous FROM bot_subscription WHERE id = $1 FOR UPDATE) AS old
        WHERE s.id = old.id
        RETURNING old.previous`,
      [subscriptionId, watch.id, watch.pattern],
    );
    return rows[0][0]?.previous ?? null;
  }

  async end(subscription: BotSubscriptionEntity): Promise<boolean> {
    const result = await this.repository.delete({ id: subscription.id });
    return result.affected === 1;
  }

  async unsubscribe(
    organizationId: OrganizationId,
    botId: BotId,
    sessionId: SessionId,
  ): Promise<boolean> {
    const result = await this.repository.delete({
      organizationId,
      botId,
      resourceKind: 'session',
      resourceId: sessionId,
    });
    return (result.affected ?? 0) > 0;
  }

  async unsubscribePullRequest(
    organizationId: OrganizationId,
    botId: BotId,
    pull: { githubRepoId: string; number: number },
  ): Promise<boolean> {
    // UQ_bot_subscription_bot_pull_request.
    const result = await this.repository.delete({
      organizationId,
      botId,
      resourceKind: 'pull_request',
      githubRepoId: pull.githubRepoId,
      pullNumber: pull.number,
    });
    return (result.affected ?? 0) > 0;
  }

  async unsubscribePlan(
    organizationId: OrganizationId,
    botId: BotId,
    scope: BotPlanWatchScope,
    resourceId: string,
  ): Promise<boolean> {
    // UQ_bot_subscription_bot_resource.
    const result = await this.repository.delete({
      organizationId,
      botId,
      resourceKind: scope,
      resourceId,
    });
    return (result.affected ?? 0) > 0;
  }

  async endForMilestone(organizationId: OrganizationId, milestoneId: string): Promise<number> {
    // IDX_bot_subscription_resource.
    const result = await this.repository.delete({
      organizationId,
      resourceKind: 'milestone',
      resourceId: milestoneId,
    });
    return result.affected ?? 0;
  }
}
