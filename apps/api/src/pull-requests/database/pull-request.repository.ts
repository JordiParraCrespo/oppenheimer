import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { likeContains } from '@oppenheimer/backend-core';
import type {
  GithubRefusal,
  OrganizationId,
  PullRequestLane,
  PullRequestScope,
} from '@oppenheimer/shared';
import { Brackets, type EntityManager, In, Repository, type SelectQueryBuilder } from 'typeorm';
import type { ReadGap } from '../../github/application/pull-requests/pull-request-access.port';
import { scopeSql, scopeSqlParameters } from '../domain/pull-request-merge.policy';
import {
  isUnread,
  type RepositoryWalk,
  type StoredVersion,
} from '../domain/pull-request-sync.policy';
import { PullRequestResource } from '../pull-requests.resource';
import { PullRequestOrmEntity } from './pull-request.orm-entity';
import type {
  DueRepository,
  PullRequestQueueFilter,
  PullRequestQueuePage,
  PullRequestRepositoryPort,
  PullRequestTally,
  RepositorySyncState,
  StoredPullRequest,
} from './pull-request.repository.port';
import { PullRequestQueueMapper } from './pull-request-queue.mapper';
import { PullRequestRepositorySyncOrmEntity } from './pull-request-repository-sync.orm-entity';

/** The columns a write carries, in the order the `INSERT` names them. */
const COLUMNS = [
  'organizationId',
  'installationId',
  'githubRepoId',
  'repository',
  'number',
  'title',
  'authorLogin',
  'headRef',
  'headSha',
  'draft',
  'requestedReviewers',
  'lane',
  'laneReason',
  'additions',
  'deletions',
  'checks',
  'blocker',
  'mergeable',
  'gaps',
  'htmlUrl',
  'openedAt',
  'githubUpdatedAt',
  'closedAt',
  'syncedAt',
  'readAt',
] as const;
const KEY = ['organizationId', 'githubRepoId', 'number'];
const JSON_COLUMNS = new Set<string>(['laneReason', 'gaps']);
/** Postgres takes 65535 parameters a statement; a batch stays far under it. */
const UPSERT_BATCH = 200;

/** The lanes in the queue's order: the deepest reading first. */
const LANE_RANK = `CASE "pull"."lane" WHEN 'deep' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END`;
/** Whose a pull request is, decided against the reader's login: `scopeOf`'s one rule, as SQL. */
const SCOPE = scopeSql((name) => `"pull"."${name}"`);

@Injectable()
export class PullRequestRepository
  extends ScopedRepositoryBase<PullRequestOrmEntity>
  implements PullRequestRepositoryPort
{
  protected readonly resource = PullRequestResource;
  protected readonly alias = 'pull';

  constructor(
    @InjectRepository(PullRequestOrmEntity)
    protected readonly repository: Repository<PullRequestOrmEntity>,
    @InjectRepository(PullRequestRepositorySyncOrmEntity)
    private readonly syncs: Repository<PullRequestRepositorySyncOrmEntity>,
    private readonly mapper: PullRequestQueueMapper,
  ) {
    super();
  }

  async page(scope: AccessScope, filter: PullRequestQueueFilter): Promise<PullRequestQueuePage> {
    if (filter.githubRepoIds.length === 0) return { rows: [], total: 0, tallies: [], gaps: [] };
    const base = () => this.searched(scope, filter);
    const listed = base();
    if (filter.queue !== 'all') listed.andWhere(`(${SCOPE}) = :queue`, { queue: filter.queue });
    if (filter.lane) listed.andWhere('"pull"."lane" = :lane', { lane: filter.lane });
    const [{ entities, raw }, total, tallies, gaps] = await Promise.all([
      listed
        .clone()
        .addSelect(SCOPE, 'pull_scope')
        .addSelect(LANE_RANK, 'pull_lane_rank')
        .orderBy('pull_lane_rank', 'ASC')
        .addOrderBy('"pull"."openedAt"', 'ASC')
        .addOrderBy('"pull"."githubRepoId"', 'ASC')
        .addOrderBy('"pull"."number"', 'ASC')
        .offset((filter.page - 1) * filter.limit)
        .limit(filter.limit)
        .getRawAndEntities<{ pull_scope: PullRequestScope }>(),
      listed.clone().getCount(),
      this.tallies(base()),
      this.gaps(base()),
    ]);
    return {
      rows: entities.map((entity, index) => ({
        pull: this.mapper.toDomain(entity),
        scope: raw[index]?.pull_scope ?? 'watching',
      })),
      total,
      tallies,
      gaps,
    };
  }

  async syncStates(scope: AccessScope, githubRepoIds: number[]): Promise<RepositorySyncState[]> {
    if (!scope.organizationId || githubRepoIds.length === 0) return [];
    const rows = await this.syncs.find({
      where: {
        organizationId: scope.organizationId,
        githubRepoId: In(githubRepoIds.map(String)),
      },
    });
    return rows.map((row) => ({
      githubRepoId: Number(row.githubRepoId),
      syncedAt: row.syncedAt,
      refusal: row.refusal as GithubRefusal | null,
      unread: row.walkPending.some(isUnread),
    }));
  }

  async upsert(rows: StoredPullRequest[]): Promise<void> {
    await this.repository.manager.transaction((manager) => this.write(manager, rows));
  }

  async reconcile(input: {
    organizationId: OrganizationId;
    githubRepoId: number;
    rows: StoredPullRequest[];
    listed: number[];
    writtenAt: Date;
    sweepBefore: Date | null;
  }): Promise<void> {
    const key = [input.organizationId, String(input.githubRepoId)];
    await this.repository.manager.transaction(async (manager) => {
      await this.write(manager, input.rows);
      await manager.query(
        `UPDATE pull_request SET "syncedAt" = $3
          WHERE "organizationId" = $1 AND "githubRepoId" = $2
            AND number = ANY($4::int[]) AND "syncedAt" < $3`,
        [...key, input.writtenAt, input.listed],
      );
      if (!input.sweepBefore) return;
      // What no pass of the walk listed and nothing wrote since it began: a
      // pull request a webhook's refresh brought in meanwhile stays.
      await manager.query(
        `DELETE FROM pull_request
          WHERE "organizationId" = $1 AND "githubRepoId" = $2 AND "syncedAt" < $3`,
        [...key, input.sweepBefore],
      );
    });
  }

  async storedVersionsForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
  ): Promise<Map<number, StoredVersion>> {
    const rows: ({ number: number } & StoredVersion)[] = await this.repository.query(
      `SELECT number, "githubUpdatedAt", "readAt",
              ARRAY(SELECT gap->>'refusal' FROM jsonb_array_elements(gaps) AS gap) AS "gapRefusals"
         FROM pull_request
        WHERE "organizationId" = $1 AND "githubRepoId" = $2`,
      [organizationId, String(githubRepoId)],
    );
    return new Map(
      rows.map(({ number, githubUpdatedAt, readAt, gapRefusals }) => [
        number,
        { githubUpdatedAt, readAt, gapRefusals },
      ]),
    );
  }

  async walkForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
  ): Promise<RepositoryWalk> {
    const row = await this.syncs.findOne({
      select: { walkCursor: true, walkStartedAt: true, walkPending: true },
      where: { organizationId, githubRepoId: String(githubRepoId) },
    });
    return {
      cursor: row?.walkCursor ?? null,
      startedAt: row?.walkStartedAt ?? null,
      pending: row?.walkPending ?? [],
    };
  }

  async close(
    organizationId: OrganizationId,
    githubRepoId: number,
    number: number,
    updatedAt: Date,
  ): Promise<boolean> {
    const key = `"organizationId" = $1 AND "githubRepoId" = $2 AND number = $3`;
    // The SELECT sees the table as the statement found it: whether a row was there at all.
    const [{ stored }]: { stored: boolean }[] = await this.repository.query(
      `WITH closed AS (
         UPDATE pull_request
            SET "closedAt" = now(), "githubUpdatedAt" = $4, "updatedAt" = now()
          WHERE ${key} AND "githubUpdatedAt" <= $4
       )
       SELECT EXISTS (SELECT 1 FROM pull_request WHERE ${key}) AS stored`,
      [organizationId, String(githubRepoId), number, updatedAt],
    );
    return stored;
  }

  async dropRepository(organizationId: OrganizationId, githubRepoId: number): Promise<void> {
    const key = [organizationId, String(githubRepoId)];
    const unwatched = `NOT EXISTS (SELECT 1 FROM watched_repository AS watch
      WHERE watch."organizationId" = $1 AND watch."githubRepoId" = $2)`;
    await this.repository.manager.transaction(async (manager) => {
      await manager.query(
        `DELETE FROM pull_request_repository_sync
          WHERE "organizationId" = $1 AND "githubRepoId" = $2 AND ${unwatched}`,
        key,
      );
      await manager.query(
        `DELETE FROM pull_request
          WHERE "organizationId" = $1 AND "githubRepoId" = $2 AND ${unwatched}`,
        key,
      );
    });
  }

  async clearRepository(organizationId: OrganizationId, githubRepoId: number): Promise<void> {
    await this.repository.delete({ organizationId, githubRepoId: String(githubRepoId) });
  }

  async track(organizationId: OrganizationId, githubRepoId: number): Promise<void> {
    await this.syncs
      .createQueryBuilder()
      .insert()
      .values({ organizationId, githubRepoId: String(githubRepoId) })
      .orIgnore()
      .execute();
  }

  async recordSync(input: {
    organizationId: OrganizationId;
    githubRepoId: number;
    syncedAt?: Date;
    refusal: GithubRefusal | null;
    dueAt: Date;
    walk: RepositoryWalk;
  }): Promise<void> {
    // An update, never an insert: a repository nobody watches any more has no
    // row, and a reconcile that finishes after the unwatch must not bring it back.
    await this.syncs.update(
      { organizationId: input.organizationId, githubRepoId: String(input.githubRepoId) },
      {
        refusal: input.refusal,
        dueAt: input.dueAt,
        walkCursor: input.walk.cursor,
        walkStartedAt: input.walk.startedAt,
        walkPending: input.walk.pending,
        ...(input.syncedAt ? { syncedAt: input.syncedAt } : {}),
      },
    );
  }

  async claimDue(now: Date, leaseUntil: Date, limit: number): Promise<DueRepository[]> {
    // An UPDATE … RETURNING answers `[rows, affected]` through TypeORM's Postgres driver.
    const [rows]: [{ organizationId: OrganizationId; githubRepoId: string }[], number] =
      await this.syncs.query(
        `UPDATE pull_request_repository_sync AS sync SET "dueAt" = $2
         FROM (
           SELECT "organizationId", "githubRepoId" FROM pull_request_repository_sync
            WHERE "dueAt" <= $1 ORDER BY "dueAt" LIMIT $3 FOR UPDATE SKIP LOCKED
         ) AS due
        WHERE sync."organizationId" = due."organizationId" AND sync."githubRepoId" = due."githubRepoId"
        RETURNING sync."organizationId", sync."githubRepoId"`,
        [now, leaseUntil, limit],
      );
    return rows.map((row) => ({
      organizationId: row.organizationId,
      githubRepoId: Number(row.githubRepoId),
    }));
  }

  async organizationsTrackingForSystem(githubRepoId: number): Promise<OrganizationId[]> {
    const rows = await this.syncs.find({
      select: { organizationId: true },
      where: { githubRepoId: String(githubRepoId) },
    });
    return rows.map((row) => row.organizationId);
  }

  async numbersAtHeadForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
    headSha: string,
  ): Promise<number[]> {
    const rows = await this.unscopedQuery('a webhook names the workspace it concerns')
      .select('"pull"."number"', 'number')
      .where('"pull"."githubRepoId" = :githubRepoId AND "pull"."headSha" = :headSha', {
        githubRepoId: String(githubRepoId),
        headSha,
      })
      .andWhere('"pull"."organizationId" = :organizationId', { organizationId })
      .andWhere('"pull"."closedAt" IS NULL')
      .getRawMany<{ number: number }>();
    return rows.map((row) => row.number);
  }

  /**
   * The reader's open rows of the repositories they watch, under the search:
   * what every list, count and gap of one page starts from.
   */
  private searched(
    scope: AccessScope,
    filter: PullRequestQueueFilter,
  ): SelectQueryBuilder<PullRequestOrmEntity> {
    const query = this.scopedQuery(scope)
      .andWhere('"pull"."closedAt" IS NULL')
      .andWhere('"pull"."githubRepoId" IN (:...githubRepoIds)', {
        githubRepoIds: filter.githubRepoIds.map(String),
      })
      .setParameters(scopeSqlParameters(filter.viewerLogin));
    const q = filter.q?.trim();
    if (!q) return query;
    const number = /^#?(\d{1,9})$/.exec(q)?.[1];
    return query.andWhere(
      new Brackets((where) => {
        where
          .where('"pull"."title" ILIKE :q', { q: likeContains(q) })
          .orWhere('"pull"."headRef" ILIKE :q')
          .orWhere('"pull"."repository" ILIKE :q')
          .orWhere('"pull"."authorLogin" ILIKE :q');
        if (number) where.orWhere('"pull"."number" = :number', { number: Number(number) });
      }),
    );
  }

  private async tallies(
    query: SelectQueryBuilder<PullRequestOrmEntity>,
  ): Promise<PullRequestTally[]> {
    const rows = await query
      .select(SCOPE, 'scope')
      .addSelect('"pull"."lane"', 'lane')
      .addSelect('count(*)::int', 'count')
      .addSelect(`count(*) FILTER (WHERE "pull"."blocker" IS NULL)::int`, 'ready')
      .addSelect(`count(*) FILTER (WHERE "pull"."blocker" = 'conflicts')::int`, 'conflicts')
      .addSelect('min("pull"."openedAt")', 'oldest')
      .groupBy('scope')
      .addGroupBy('"pull"."lane"')
      .getRawMany<{
        scope: PullRequestScope;
        lane: PullRequestLane;
        count: number;
        ready: number;
        conflicts: number;
        oldest: Date | string;
      }>();
    return rows.map((row) => ({
      scope: row.scope,
      lane: row.lane,
      count: Number(row.count),
      ready: Number(row.ready),
      conflicts: Number(row.conflicts),
      oldestOpenedAt: new Date(row.oldest),
    }));
  }

  private async gaps(query: SelectQueryBuilder<PullRequestOrmEntity>): Promise<ReadGap[]> {
    const [sql, parameters] = query
      .select('"pull"."gaps"', 'gaps')
      .andWhere(`"pull"."gaps" <> '[]'::jsonb`)
      .getQueryAndParameters();
    const rows: ReadGap[] = await this.repository.query(
      `SELECT DISTINCT gap->>'what' AS what, gap->>'refusal' AS refusal
         FROM (${sql}) AS read, jsonb_array_elements(read.gaps) AS gap
        ORDER BY what, refusal`,
      parameters,
    );
    return rows.map((row) => ({ what: row.what, refusal: row.refusal }));
  }

  /**
   * One guarded upsert per batch: a row whose stored answer is newer than the
   * one being written (`githubUpdatedAt`) is left as it is, a closed one
   * included, so a cached or late read never reopens what GitHub closed.
   */
  private async write(manager: EntityManager, rows: StoredPullRequest[]): Promise<void> {
    for (let start = 0; start < rows.length; start += UPSERT_BATCH) {
      const batch = rows.slice(start, start + UPSERT_BATCH).map((row) => {
        const persisted = this.mapper.toPersistence(row);
        return COLUMNS.map((column) =>
          JSON_COLUMNS.has(column) ? JSON.stringify(persisted[column]) : persisted[column],
        );
      });
      const values = batch
        .map(
          (_, row) =>
            `(${COLUMNS.map((_, column) => `$${row * COLUMNS.length + column + 1}`).join(', ')})`,
        )
        .join(', ');
      const updates = COLUMNS.filter((column) => !KEY.includes(column))
        .map((column) => `"${column}" = EXCLUDED."${column}"`)
        .join(', ');
      await manager.query(
        `INSERT INTO pull_request (${COLUMNS.map((column) => `"${column}"`).join(', ')})
         VALUES ${values}
         ON CONFLICT ("organizationId", "githubRepoId", number) DO UPDATE
           SET ${updates}, "updatedAt" = now()
           WHERE pull_request."githubUpdatedAt" <= EXCLUDED."githubUpdatedAt"`,
        batch.flat(),
      );
    }
  }
}
