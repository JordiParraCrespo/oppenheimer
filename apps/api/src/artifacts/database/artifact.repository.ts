import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import { ArtifactMapper } from '../artifact.mapper';
import type { ArtifactEntity, ArtifactSummary } from '../domain/artifact.entity';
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
    return this.outbox.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `artifact:${artifact.organizationId}`,
      ]);
      // IDX_artifact_org_updated.
      const count = await manager
        .getRepository(ArtifactOrmEntity)
        .count({ where: { organizationId: artifact.organizationId } });
      if (count >= cap) return false;
      await manager.getRepository(ArtifactOrmEntity).insert(record);
      return true;
    });
  }

  async revise(artifact: ArtifactEntity, botId: string): Promise<boolean> {
    const record = this.mapper.toPersistence(artifact);
    // PK_artifact; the bot in the condition is what keeps a revision the publisher's,
    // and the link closes in the same write as the new page.
    const result = await this.repository.update(
      { id: artifact.id, organizationId: artifact.organizationId, botId },
      {
        title: record.title,
        format: record.format,
        content: record.content,
        shareSlug: record.shareSlug,
        sharedAt: record.sharedAt,
      },
    );
    return result.affected === 1;
  }

  async findOne(organizationId: string, id: string): Promise<Option<ArtifactEntity>> {
    // PK_artifact.
    const record = await this.repository.findOne({ where: { id, organizationId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findSummaries(organizationId: string, limit: number): Promise<ArtifactSummary[]> {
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

  async saveShare(artifact: ArtifactEntity): Promise<boolean> {
    // PK_artifact; `"shareSlug" IS NULL` keeps the first link the only one. Raw, so
    // `updatedAt` stays the page's last change and the gallery's order holds.
    const [, affected]: [unknown[], number] = await this.repository.query(
      `UPDATE artifact SET "shareSlug" = $1, "sharedAt" = $2
        WHERE id = $3 AND "organizationId" = $4 AND "shareSlug" IS NULL`,
      [artifact.shareSlug, artifact.sharedAt, artifact.id, artifact.organizationId],
    );
    return affected === 1;
  }

  async saveUnshare(artifact: ArtifactEntity): Promise<boolean> {
    // PK_artifact.
    const [, affected]: [unknown[], number] = await this.repository.query(
      `UPDATE artifact SET "shareSlug" = NULL, "sharedAt" = NULL
        WHERE id = $1 AND "organizationId" = $2`,
      [artifact.id, artifact.organizationId],
    );
    return affected === 1;
  }

  async findByShareSlug(slug: string): Promise<Option<ArtifactEntity>> {
    // UQ_artifact_share_slug.
    const record = await this.repository.findOne({ where: { shareSlug: slug } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async delete(organizationId: string, id: string): Promise<boolean> {
    // PK_artifact.
    const result = await this.repository.delete({ id, organizationId });
    return result.affected === 1;
  }
}
