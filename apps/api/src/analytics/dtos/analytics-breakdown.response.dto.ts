import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { AnalyticsTotalsDto } from './analytics.response.dto';

/** One row of a breakdown: a session's, a task's or a project's figures. */
export class AnalyticsBreakdownRowDto extends AnalyticsTotalsDto {
  @ApiProperty({ format: 'uuid', description: 'The session, task or project.' })
  id!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: "A session's name or a task's title; null for a project, which clients name.",
  })
  name!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The project a session or a project row is; null for a task, which spans them.',
  })
  projectId!: string | null;

  @ApiProperty({ description: 'Sessions counted; 1 for a session.' })
  sessions!: number;
}

/** Where the page is in the breakdown. */
export class AnalyticsBreakdownMetaDto {
  @ApiProperty({ description: 'Rows in the whole breakdown, across all pages.', example: 59 })
  total!: number;

  @ApiProperty({
    description: '1-based page answered; the last one when the one asked for is past the end.',
    example: 1,
  })
  page!: number;

  @ApiProperty({ description: 'Rows per page.', example: 10 })
  limit!: number;

  @ApiProperty({ example: 6 })
  totalPages!: number;
}

export class AnalyticsBreakdownResponseDto extends PaginatedResponseDto(
  AnalyticsBreakdownRowDto,
  AnalyticsBreakdownMetaDto,
) {}
