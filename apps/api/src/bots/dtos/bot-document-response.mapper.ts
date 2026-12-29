import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { BotDocumentName } from '@oppenheimer/shared';
import type { BotDocumentRevisionPage } from '../database/bot-document.repository.port';
import type { BotDocumentRevision } from '../domain/bot.types';
import { BotDocumentEntity } from '../domain/documents/bot-document.entity';
import { encodeBotRevisionCursor } from '../domain/documents/bot-revision-cursor.policy';
import { BotDocumentResponseDto } from './bot-document.response.dto';
import {
  type BotDocumentRevisionPageResponseDto,
  BotDocumentRevisionResponseDto,
} from './bot-document-revision.response.dto';

@Injectable()
export class BotDocumentResponseMapper
  implements ResponseMapper<BotDocumentEntity, BotDocumentResponseDto>
{
  toResponse(entity: BotDocumentEntity): BotDocumentResponseDto {
    const dto = new BotDocumentResponseDto();
    dto.name = entity.name;
    dto.content = entity.content;
    dto.revision = entity.revision;
    dto.updatedBy = entity.updatedBy;
    dto.updatedByUserId = entity.updatedByUserId;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  revisionToResponse(revision: BotDocumentRevision): BotDocumentRevisionResponseDto {
    const dto = new BotDocumentRevisionResponseDto();
    dto.id = revision.id;
    dto.name = revision.name;
    dto.revision = revision.revision;
    dto.content = revision.content;
    dto.author = revision.author;
    dto.authorUserId = revision.authorUserId;
    dto.note = revision.note;
    dto.revertedFrom = revision.revertedFrom;
    dto.createdAt = revision.createdAt.toISOString();
    return dto;
  }

  /** A page of the walk, its cursor issued for the document it was read from. */
  revisionPageToResponse(
    page: BotDocumentRevisionPage,
    name: BotDocumentName,
    limit: number,
  ): BotDocumentRevisionPageResponseDto {
    return {
      data: page.items.map((revision) => this.revisionToResponse(revision)),
      meta: {
        limit,
        nextCursor: page.next === null ? null : encodeBotRevisionCursor(name, page.next),
      },
    };
  }
}
