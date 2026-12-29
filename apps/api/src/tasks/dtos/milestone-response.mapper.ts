import { Injectable } from '@nestjs/common';
import type { KeysetCursor, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { MilestoneProgress } from '../database/milestone.repository.port';
import type { MilestoneEntity } from '../domain/milestone.entity';
import { encodeMilestoneListCursor } from '../domain/milestone-list-cursor.policy';
import { MilestonePageResponseDto, MilestoneResponseDto } from './milestone.response.dto';

@Injectable()
export class MilestoneResponseMapper
  implements ResponseMapper<MilestoneEntity, MilestoneResponseDto>
{
  toResponse(
    entity: MilestoneEntity,
    progress: MilestoneProgress = { done: 0, total: 0 },
  ): MilestoneResponseDto {
    const dto = new MilestoneResponseDto();
    dto.id = entity.id;
    dto.projectId = entity.projectId;
    dto.name = entity.name;
    dto.startDate = entity.startDate;
    dto.targetDate = entity.targetDate;
    dto.doneCount = progress.done;
    dto.totalCount = progress.total;
    dto.version = entity.version;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /**
   * One page of the list, with the cursor of the page after it. The page is
   * typed here, not imported from the repository port, which imports this file.
   */
  toPageResponse(
    page: {
      items: readonly { milestone: MilestoneEntity; progress: MilestoneProgress }[];
      total: number;
      next: KeysetCursor | null;
    },
    limit: number,
  ): MilestonePageResponseDto {
    const dto = new MilestonePageResponseDto();
    dto.data = page.items.map(({ milestone, progress }) => this.toResponse(milestone, progress));
    dto.meta = {
      total: page.total,
      limit,
      nextCursor: page.next ? encodeMilestoneListCursor(page.next) : null,
    };
    return dto;
  }
}
