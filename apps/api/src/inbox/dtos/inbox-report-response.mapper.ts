import { Injectable } from '@nestjs/common';
import type { KeysetPage, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { InboxReportStatus } from '@oppenheimer/shared';
import type { InboxReportEntity } from '../domain/inbox-report.entity';
import { encodeInboxReportCursor } from '../domain/inbox-report-cursor.policy';
import {
  type InboxReportPageResponseDto,
  InboxReportResponseDto,
} from './inbox-report.response.dto';

@Injectable()
export class InboxReportResponseMapper
  implements ResponseMapper<InboxReportEntity, InboxReportResponseDto>
{
  /** A page of the walk, its cursor issued for the status it was read in. */
  toPageResponse(
    page: KeysetPage<InboxReportEntity>,
    status: InboxReportStatus,
    limit: number,
  ): InboxReportPageResponseDto {
    return {
      data: page.items.map((report) => this.toResponse(report)),
      meta: { limit, nextCursor: page.next ? encodeInboxReportCursor(status, page.next) : null },
    };
  }

  /** The stored key stays here: a picture is read by its id, through the API. */
  toResponse(entity: InboxReportEntity): InboxReportResponseDto {
    const dto = new InboxReportResponseDto();
    dto.id = entity.id;
    dto.title = entity.title;
    dto.body = entity.body;
    dto.source = entity.source;
    dto.link = entity.link;
    dto.images = entity.images.map(({ id, mimeType, sizeBytes, name }) => ({
      id,
      mimeType,
      sizeBytes,
      name,
    }));
    dto.status = entity.status;
    dto.answer = entity.answer;
    dto.answeredAt = entity.answeredAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }
}
