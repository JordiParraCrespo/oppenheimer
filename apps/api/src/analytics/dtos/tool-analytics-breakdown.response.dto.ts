import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { AnalyticsBreakdownMetaDto } from './analytics-breakdown.response.dto';
import { ToolAnalyticsToolDto } from './tool-analytics.response.dto';

export class ToolAnalyticsBreakdownResponseDto extends PaginatedResponseDto(
  ToolAnalyticsToolDto,
  AnalyticsBreakdownMetaDto,
) {}
