import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { flagSegmentCursor } from '../application/flag-segment-cursor.policy';
import type { FlagSegmentEntity } from '../domain/flag-segment.entity';
import type { FlagSegmentPageResponseDto } from './flag-segment.response.dto';
import { FlagSegmentResponseDto } from './flag-segment.response.dto';

@Injectable()
export class FlagSegmentResponseMapper
  implements ResponseMapper<FlagSegmentEntity, FlagSegmentResponseDto>
{
  /** `usedBy` is the flags whose rules target it — the caller knows, the segment does not. */
  toResponse(entity: FlagSegmentEntity, usedBy: string[] = []): FlagSegmentResponseDto {
    const dto = new FlagSegmentResponseDto();
    dto.key = entity.key;
    dto.name = entity.name;
    dto.description = entity.description;
    dto.conditions = entity.conditions;
    dto.usedBy = usedBy;
    dto.updatedBy = entity.updatedBy;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(
    page: ListPage<{ entity: FlagSegmentEntity; usedBy: string[] }>,
    limit: number,
  ): FlagSegmentPageResponseDto {
    return toListPageResponse(page, limit, flagSegmentCursor.encode, ({ entity, usedBy }) =>
      this.toResponse(entity, usedBy),
    );
  }
}
