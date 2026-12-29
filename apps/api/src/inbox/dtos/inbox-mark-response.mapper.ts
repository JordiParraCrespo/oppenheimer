import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { inboxMarkCursor } from '../application/inbox-mark-cursor.policy';
import type { InboxMarkEntity } from '../domain/inbox-mark.entity';
import type { InboxMarkPageResponseDto } from './inbox-mark.response.dto';
import { InboxMarkResponseDto } from './inbox-mark.response.dto';

@Injectable()
export class InboxMarkResponseMapper
  implements ResponseMapper<InboxMarkEntity, InboxMarkResponseDto>
{
  toResponse(entity: InboxMarkEntity): InboxMarkResponseDto {
    const dto = new InboxMarkResponseDto();
    dto.itemKey = entity.itemKey;
    dto.mark = entity.mark;
    dto.until = entity.until?.toISOString() ?? null;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(page: ListPage<InboxMarkEntity>, limit: number): InboxMarkPageResponseDto {
    return toListPageResponse(page, limit, inboxMarkCursor.encode, (row) => this.toResponse(row));
  }
}
