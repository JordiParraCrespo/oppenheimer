import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { AnalyticsBreakdownMetaDto } from './analytics-breakdown.response.dto';
import { SessionAnalyticsFiguresDto } from './session-analytics.response.dto';

/** One row of the Sessions tab's table: a session's, a task's or a project's figures. */
export class SessionAnalyticsBreakdownRowDto extends SessionAnalyticsFiguresDto {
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

export class SessionAnalyticsBreakdownResponseDto extends PaginatedResponseDto(
  SessionAnalyticsBreakdownRowDto,
  AnalyticsBreakdownMetaDto,
) {}
