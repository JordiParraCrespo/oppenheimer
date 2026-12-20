import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { WorkMilestoneDto } from './work-analytics.response.dto';

/** Where the page is in the open milestones. */
export class WorkMilestonesMetaDto {
  @ApiProperty({ description: 'Open milestones in all, across every page.', example: 23 })
  total!: number;

  @ApiProperty({
    description: '1-based page answered; the last one when the one asked for is past the end.',
    example: 1,
  })
  page!: number;

  @ApiProperty({ description: 'Milestones per page.', example: 10 })
  limit!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

/** `GET /plan/analytics/milestones`: one page of the open milestones, late ones first. */
export class WorkMilestonesResponseDto extends PaginatedResponseDto(
  WorkMilestoneDto,
  WorkMilestonesMetaDto,
) {}
