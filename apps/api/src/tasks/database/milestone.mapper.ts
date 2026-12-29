import { Injectable } from '@nestjs/common';
import type { KeysetCursor, Mapper } from '@oppenheimer/backend-ddd';
import type { PlanSummaryMilestone } from '@oppenheimer/shared/plan';
import { MilestoneOrmEntity } from './database/milestone.orm-entity';
import { MilestoneEntity } from './domain/milestone.entity';
import { encodeMilestoneListCursor } from './domain/milestone-list-cursor.policy';
import { MilestonePageResponseDto, MilestoneResponseDto } from './dtos/milestone.response.dto';

/** How far a milestone is: its tasks, and those of them Done. Read by the query, never stored. */
export interface MilestoneProgress {
  done: number;
  total: number;
}

@Injectable()
export class MilestoneMapper
  implements Mapper<MilestoneEntity, MilestoneOrmEntity, MilestoneResponseDto>
{
  toPersistence(entity: MilestoneEntity): MilestoneOrmEntity {
    const record = new MilestoneOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.projectId = entity.projectId;
    record.name = entity.name;
    record.startDate = entity.startDate;
    record.targetDate = entity.targetDate;
    record.createdByUserId = entity.createdByUserId;
    record.version = entity.version;
    record.idempotencyKey = entity.idempotencyKey;
    return record;
  }

  toDomain(record: MilestoneOrmEntity): MilestoneEntity {
    return MilestoneEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        projectId: record.projectId,
        name: record.name,
        startDate: record.startDate ?? null,
        targetDate: record.targetDate ?? null,
        createdByUserId: record.createdByUserId ?? null,
        version: record.version,
        idempotencyKey: record.idempotencyKey ?? null,
      },
    });
  }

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

  /** What `summarizePlan` reads of a milestone. */
  toSummaryMilestone(entity: MilestoneEntity): PlanSummaryMilestone {
    return {
      id: entity.id,
      projectId: entity.projectId,
      name: entity.name,
      targetDate: entity.targetDate,
    };
  }
}
