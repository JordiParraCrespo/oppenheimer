import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { ArtifactFormat } from '@oppenheimer/shared';
import { isBotId } from '../../auth/domain/stored-id.policy';
import { ArtifactEntity, type ArtifactSummary } from '../domain/artifact.entity';
import { ArtifactOrmEntity } from './artifact.orm-entity';

@Injectable()
export class ArtifactMapper implements PersistenceMapper<ArtifactEntity, ArtifactOrmEntity> {
  toPersistence(entity: ArtifactEntity): ArtifactOrmEntity {
    const record = new ArtifactOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.title = storableText(entity.title);
    record.format = entity.format;
    record.content = storableText(entity.content);
    record.shareSlug = entity.shareSlug;
    record.sharedAt = entity.sharedAt;
    record.shareApprovalIds = [...entity.shareApprovalIds];
    return record;
  }

  toDomain(record: ArtifactOrmEntity): ArtifactEntity {
    return ArtifactEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        title: record.title,
        format: record.format as ArtifactFormat,
        content: record.content,
        shareSlug: record.shareSlug,
        sharedAt: record.sharedAt,
        shareApprovalIds: record.shareApprovalIds ?? [],
      },
    });
  }

  /** A raw row of the list's select: every column but the content, and its length. */
  toSummary(input: unknown): ArtifactSummary {
    const row = (input ?? {}) as Record<string, unknown>;
    return {
      id: String(row.id),
      botId: isBotId(row.botId) ? row.botId : null,
      title: String(row.title),
      format: String(row.format) as ArtifactFormat,
      length: Number(row.length),
      shareSlug: typeof row.shareSlug === 'string' ? row.shareSlug : null,
      sharedAt: row.sharedAt ? new Date(String(row.sharedAt)) : null,
      createdAt: new Date(String(row.createdAt)),
      updatedAt: new Date(String(row.updatedAt)),
    };
  }
}
