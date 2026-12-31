import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { GmailWatchFailure } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { In, IsNull, Repository } from 'typeorm';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { MailResource } from '../mail.resource';
import { GmailConnectionMapper } from './gmail-connection.mapper';
import { GmailConnectionOrmEntity } from './gmail-connection.orm-entity';
import type { GmailConnectionRepositoryPort } from './gmail-connection.repository.port';
import { GmailWatchCheckOrmEntity } from './gmail-watch-check.orm-entity';

@Injectable()
export class GmailConnectionRepository
  extends ScopedRepositoryBase<GmailConnectionOrmEntity>
  implements GmailConnectionRepositoryPort
{
  protected readonly resource = MailResource;
  protected readonly alias = 'connection';

  constructor(
    @InjectRepository(GmailConnectionOrmEntity)
    protected readonly repository: Repository<GmailConnectionOrmEntity>,
    private readonly mapper: GmailConnectionMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findAllOwn(scope: AccessScope): Promise<GmailConnectionEntity[]> {
    const records = await this.ownQuery(scope)
      .orderBy('connection.createdAt', 'ASC')
      .addOrderBy('connection.id', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOwnById(scope: AccessScope, id: string): Promise<Option<GmailConnectionEntity>> {
    const record = await this.ownQuery(scope).andWhere('connection.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(connection: GmailConnectionEntity, limit: number): Promise<CappedInsertOutcome> {
    const { organizationId, userId, googleSubject } = connection;
    return this.outbox.transaction(async (manager) => {
      // One new account per person at a time: a second waits here, then counts the first.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `gmail_connection:${organizationId}:${userId}`,
      ]);
      const repository = manager.getRepository(GmailConnectionOrmEntity);
      if (await repository.existsBy({ organizationId, userId, googleSubject })) return 'taken';
      const held = await repository.countBy({ organizationId, userId });
      if (held >= limit) return 'limit_reached';
      await repository.insert(this.mapper.toPersistence(connection));
      return 'inserted';
    });
  }

  async saveGrant(connection: GmailConnectionEntity): Promise<void> {
    const record = this.mapper.toPersistence(connection);
    const { id, organizationId, userId } = record;
    const { googleSubject, accountEmail, refreshTokenSealed, scopes, status, disconnectedAt } =
      record;
    await this.outbox.writeWithEvents([connection], async (manager) => {
      await manager
        .getRepository(GmailConnectionOrmEntity)
        .update(
          { id, organizationId, userId },
          { googleSubject, accountEmail, refreshTokenSealed, scopes, status, disconnectedAt },
        );
    });
  }

  async saveLabel({ id, organizationId, userId, label }: GmailConnectionEntity): Promise<void> {
    await this.repository.update({ id, organizationId, userId }, { label });
  }

  async markHistory(connection: GmailConnectionEntity, historyId: string): Promise<boolean> {
    const result = await this.repository.update(
      {
        id: connection.id,
        organizationId: connection.organizationId,
        historyId: connection.historyId ?? IsNull(),
      },
      { historyId },
    );
    return result.affected === 1;
  }

  async forgetHistoryExcept(polledIds: readonly string[]): Promise<number> {
    // An UPDATE answers `[rows, affected]` through `manager.query`.
    const [, affected]: [unknown[], number] = await this.repository.manager.query(
      `UPDATE "gmail_connection" SET "historyId" = NULL
        WHERE "historyId" IS NOT NULL AND NOT ("id" = ANY($1::uuid[]))`,
      [[...polledIds]],
    );
    return affected;
  }

  async findManyForSystem(ids: readonly string[]): Promise<GmailConnectionEntity[]> {
    if (ids.length === 0) return [];
    const records = await this.repository.findBy({ id: In([...ids]), status: 'active' });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async recordWatchRead(connectionId: string, at: Date, historyReset: boolean): Promise<void> {
    // A connection deleted mid-poll has no row to hold it: insert nothing then.
    await this.repository.manager.query(
      `INSERT INTO "gmail_watch_check" ("connectionId", "organizationId", "checkedAt", "historyResetAt")
       SELECT c."id", c."organizationId", $2::timestamptz, CASE WHEN $3::boolean THEN $2::timestamptz END
         FROM "gmail_connection" c WHERE c."id" = $1::uuid
       ON CONFLICT ("connectionId") DO UPDATE SET
         "checkedAt" = GREATEST("gmail_watch_check"."checkedAt", EXCLUDED."checkedAt"),
         "historyResetAt" = GREATEST("gmail_watch_check"."historyResetAt", EXCLUDED."historyResetAt"),
         "updatedAt" = now()`,
      [connectionId, at, historyReset],
    );
  }

  async recordWatchFailure(
    connectionId: string,
    at: Date,
    failure: GmailWatchFailure,
  ): Promise<void> {
    await this.repository.manager.query(
      `INSERT INTO "gmail_watch_check" ("connectionId", "organizationId", "failedAt", "failure")
       SELECT c."id", c."organizationId", $2::timestamptz, $3::varchar
         FROM "gmail_connection" c WHERE c."id" = $1::uuid
       ON CONFLICT ("connectionId") DO UPDATE SET
         "failedAt" = EXCLUDED."failedAt", "failure" = EXCLUDED."failure", "updatedAt" = now()
       WHERE "gmail_watch_check"."failedAt" IS NULL
          OR "gmail_watch_check"."failedAt" <= EXCLUDED."failedAt"`,
      [connectionId, at, failure],
    );
  }

  async markRevoked(connection: GmailConnectionEntity): Promise<void> {
    await this.outbox.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .update(GmailConnectionOrmEntity)
        .set({ status: 'revoked', disconnectedAt: connection.disconnectedAt })
        .where('"id" = :id AND "organizationId" = :organizationId', {
          id: connection.id,
          organizationId: connection.organizationId,
        })
        .andWhere(`"status" = 'active' AND "refreshTokenSealed" = :sealed`, {
          sealed: connection.refreshTokenSealed,
        })
        .execute();
      if (result.affected === 1) await this.outbox.stageEvents(manager, connection.domainEvents);
    });
    connection.clearEvents();
  }

  async delete(connection: GmailConnectionEntity): Promise<void> {
    await this.repository.delete({
      id: connection.id,
      organizationId: connection.organizationId,
      userId: connection.userId,
    });
  }

  /**
   * The workspace clause is the scope's; the owner is this repository's, so
   * even a caller who can read every row of the workspace reads only their own.
   */
  private ownQuery(scope: AccessScope) {
    return this.scopedQuery(scope)
      .andWhere('connection.userId = :userId', { userId: scope.userId })
      .leftJoinAndMapOne(
        'connection.watchCheck',
        GmailWatchCheckOrmEntity,
        'watchCheck',
        '"watchCheck"."connectionId" = connection.id',
      );
  }
}
