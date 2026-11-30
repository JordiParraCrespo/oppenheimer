import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import type { Mapper } from '@oppenheimer/backend-ddd';
import type { ArtifactFormat } from '@oppenheimer/shared';
import { ArtifactOrmEntity } from './database/artifact.orm-entity';
import { ArtifactEntity, type ArtifactSummary } from './domain/artifact.entity';
import {
  ArtifactResponseDto,
  ArtifactSummaryResponseDto,
  SharedArtifactResponseDto,
} from './dtos/artifact.response.dto';

@Injectable()
export class ArtifactMapper
  implements Mapper<ArtifactEntity, ArtifactOrmEntity, ArtifactResponseDto>
{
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
      botId: typeof row.botId === 'string' ? row.botId : null,
      title: String(row.title),
      format: String(row.format) as ArtifactFormat,
      length: Number(row.length),
      shareSlug: typeof row.shareSlug === 'string' ? row.shareSlug : null,
      sharedAt: row.sharedAt ? new Date(String(row.sharedAt)) : null,
      createdAt: new Date(String(row.createdAt)),
      updatedAt: new Date(String(row.updatedAt)),
    };
  }

  toResponse(entity: ArtifactEntity): ArtifactResponseDto {
    const dto = new ArtifactResponseDto();
    dto.id = entity.id;
    dto.botId = entity.botId;
    dto.title = entity.title;
    dto.format = entity.format;
    dto.length = entity.content.length;
    dto.content = entity.content;
    dto.shareSlug = entity.shareSlug;
    dto.sharedAt = entity.sharedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /** The public link's answer: the page alone, never its workspace, its bot or its id. */
  toSharedResponse(entity: ArtifactEntity, runsHtml: boolean): SharedArtifactResponseDto {
    const dto = new SharedArtifactResponseDto();
    dto.runsHtml = runsHtml;
    dto.title = entity.title;
    dto.format = entity.format;
    dto.content = entity.content;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toSummaryResponse(summary: ArtifactSummary): ArtifactSummaryResponseDto {
    const dto = new ArtifactSummaryResponseDto();
    dto.id = summary.id;
    dto.botId = summary.botId;
    dto.title = summary.title;
    dto.format = summary.format;
    dto.length = summary.length;
    dto.shareSlug = summary.shareSlug;
    dto.sharedAt = summary.sharedAt?.toISOString() ?? null;
    dto.createdAt = summary.createdAt.toISOString();
    dto.updatedAt = summary.updatedAt.toISOString();
    return dto;
  }
}
