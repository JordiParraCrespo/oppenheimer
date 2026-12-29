import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ArtifactEntity, ArtifactSummary } from '../domain/artifact.entity';
import {
  ArtifactResponseDto,
  ArtifactSummaryResponseDto,
  SharedArtifactResponseDto,
} from './artifact.response.dto';

@Injectable()
export class ArtifactResponseMapper implements ResponseMapper<ArtifactEntity, ArtifactResponseDto> {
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
