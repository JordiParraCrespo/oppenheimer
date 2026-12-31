import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import type { ArtifactEntity, ArtifactSummary } from '../domain/artifact.entity';
import { ArtifactMapper } from './artifact.mapper';
import { ArtifactOrmEntity } from './artifact.orm-entity';
import type { ArtifactRepositoryPort } from './artifact.repository.port';

/**
 * A workspace's artifacts. Every read and write names the workspace, so an
 * artifact's id alone never reaches another workspace's.
 */
@Injectable()
export class ArtifactRepository implements ArtifactRepositoryPort {
  constructor(
    @InjectRepository(ArtifactOrmEntity)
    private readonly repository: Repository<ArtifactOrmEntity>,
    private readonly mapper: ArtifactMapper,
    private readonly outbox: OutboxService,
  ) {}

  async insertWithin(artifact: ArtifactEntity, cap: number): Promise<boolean> {
    const record = this.mapper.toPersistence(artifact);
    const inserted = await this.outbox.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `artifact:${artifact.organizationId}`,
      ]);
      // IDX_artifact_org_updated.
      const count = await manager
        .getRepository(ArtifactOrmEntity)
        .count({ where: { organizationId: artifact.organizationId } });
      if (count >= cap) return false;
      await manager.getRepository(ArtifactOrmEntity).insert(record);
      await this.outbox.stageEvents(manager, artifact.domainEvents);
      return true;
    });
    if (inserted) artifact.clearEvents();
    return inserted;
  }

  async revise(artifact: ArtifactEntity, botId: BotId): Promise<boolean> {
    const record = this.mapper.toPersistence(artifact);
    const revised = await this.outbox.transaction(async (manager) => {
      // PK_artifact; the bot in the condition is what keeps a revision the publisher's,
      // and the link closes in the same write as the new page.
      const result = await manager.getRepository(ArtifactOrmEntity).update(
        { id: artifact.id, organizationId: artifact.organizationId, botId },
        {
          title: record.title,
          format: record.format,
          content: record.content,
          shareSlug: record.shareSlug,
          sharedAt: record.sharedAt,
        },
      );
      if (result.affected !== 1) return false;
      await this.outbox.stageEvents(manager, artifact.domainEvents);
      return true;
    });
    if (revised) artifact.clearEvents();
    return revised;
  }

  async findOne(organizationId: OrganizationId, id: string): Promise<Option<ArtifactEntity>> {
    // PK_artifact.
    const record = await this.repository.findOne({ where: { id, organizationId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findSummaries(organizationId: OrganizationId, limit: number): Promise<ArtifactSummary[]> {
    // IDX_artifact_org_updated, scanned backwards; the content stays in the table.
    const rows: unknown[] = await this.repository
      .createQueryBuilder('artifact')
      .select([
        'artifact.id AS id',
        'artifact.botId AS "botId"',
        'artifact.title AS title',
        'artifact.format AS format',
        'char_length(artifact.content) AS length',
        'artifact.shareSlug AS "shareSlug"',
        'artifact.sharedAt AS "sharedAt"',
        'artifact.createdAt AS "createdAt"',
        'artifact.updatedAt AS "updatedAt"',
      ])
      .where('artifact.organizationId = :organizationId', { organizationId })
      .orderBy('artifact.updatedAt', 'DESC')
      .addOrderBy('artifact.id', 'DESC')
      .limit(limit)
      .getRawMany();
    return rows.map((row) => this.mapper.toSummary(row));
  }

  async saveShare(artifact: ArtifactEntity, approvalId: string | null): Promise<boolean> {
    const record = this.mapper.toPersistence(artifact);
    const shared = await this.outbox.transaction(async (manager) => {
      // PK_artifact. `"shareSlug" IS NULL` keeps the first link the only one; the page
      // as it was read keeps a revision that landed in between from going public
      // unapproved; an approval that already opened a link (the row keeps every one
      // that did) opens no second one. Raw, so `updatedAt` stays the page's last change.
      const [, affected]: [unknown[], number] = await manager.query(
        `UPDATE artifact SET "shareSlug" = $1, "sharedAt" = $2,
            "shareApprovalIds" = CASE WHEN $8::uuid IS NULL THEN "shareApprovalIds"
              ELSE array_append("shareApprovalIds", $8::uuid) END
          WHERE id = $3 AND "organizationId" = $4 AND "shareSlug" IS NULL
            AND title = $5 AND format = $6 AND content = $7
            AND ($8::uuid IS NULL OR NOT ($8::uuid = ANY("shareApprovalIds")))`,
        [
          record.shareSlug,
          record.sharedAt,
          record.id,
          record.organizationId,
          record.title,
          record.format,
          record.content,
          approvalId,
        ],
      );
      if (affected !== 1) return false;
      await this.outbox.stageEvents(manager, artifact.domainEvents);
      return true;
    });
    if (shared) artifact.clearEvents();
    return shared;
  }

  async saveShareApproval(artifact: ArtifactEntity, approvalId: string): Promise<boolean> {
    // PK_artifact. Only while the link read is still the open one; an approval already
    // recorded is left as it is, so two runs of one job both answer the link.
    const [, affected]: [unknown[], number] = await this.repository.manager.query(
      `UPDATE artifact SET "shareApprovalIds" = CASE WHEN $4::uuid = ANY("shareApprovalIds")
          THEN "shareApprovalIds" ELSE array_append("shareApprovalIds", $4::uuid) END
        WHERE id = $1 AND "organizationId" = $2 AND "shareSlug" = $3`,
      [artifact.id, artifact.organizationId, artifact.shareSlug, approvalId],
    );
    return affected === 1;
  }

  async saveUnshare(artifact: ArtifactEntity): Promise<boolean> {
    const unshared = await this.outbox.transaction(async (manager) => {
      // PK_artifact.
      const [, affected]: [unknown[], number] = await manager.query(
        `UPDATE artifact SET "shareSlug" = NULL, "sharedAt" = NULL
          WHERE id = $1 AND "organizationId" = $2`,
        [artifact.id, artifact.organizationId],
      );
      if (affected !== 1) return false;
      await this.outbox.stageEvents(manager, artifact.domainEvents);
      return true;
    });
    if (unshared) artifact.clearEvents();
    return unshared;
  }

  async findByShareSlug(slug: string): Promise<Option<ArtifactEntity>> {
    // UQ_artifact_share_slug.
    const record = await this.repository.findOne({ where: { shareSlug: slug } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async delete(artifact: ArtifactEntity): Promise<boolean> {
    const deleted = await this.outbox.transaction(async (manager) => {
      // PK_artifact.
      const result = await manager
        .getRepository(ArtifactOrmEntity)
        .delete({ id: artifact.id, organizationId: artifact.organizationId });
      if (result.affected !== 1) return false;
      await this.outbox.stageEvents(manager, artifact.domainEvents);
      return true;
    });
    if (deleted) artifact.clearEvents();
    return deleted;
  }

  async countMade(
    organizationId: OrganizationId,
    range: { from: string; to: string; timeZone: string },
  ): Promise<number> {
    if (range.from > range.to) return 0;
    // IDX_artifact_org_updated: a workspace keeps a capped few, so its rows are read whole.
    const [row]: { made: string }[] = await this.repository.query(
      `SELECT count(*) AS "made" FROM artifact
        WHERE "organizationId" = $1
          AND "createdAt" >= ($3::date)::timestamp AT TIME ZONE $2
          AND "createdAt" < ($4::date + 1)::timestamp AT TIME ZONE $2`,
      [organizationId, range.timeZone, range.from, range.to],
    );
    return Number(row?.made ?? 0);
  }
}
