import {
  toolAnalyticsFailingToolSchema,
  toolAnalyticsResponseSchema,
  toolAnalyticsServerSchema,
  toolAnalyticsToolSchema,
  toolAnalyticsTotalsSchema,
  toolCallsByDaySchema,
  toolCallsBySourceSchema,
  toolCallsSchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** Calls, and how many failed. */
export class ToolCallsDto extends createZodDto(toolCallsSchema) {}

/** The range's calls, split by source. */
export class ToolCallsBySourceDto extends createZodDto(toolCallsBySourceSchema) {}

/** Calls per day, split by source. */
export class ToolCallsByDayDto extends createZodDto(toolCallsByDaySchema) {}

/** The range's headline. */
export class ToolAnalyticsTotalsDto extends createZodDto(toolAnalyticsTotalsSchema) {}

/** One tool of one source. */
export class ToolAnalyticsToolDto extends createZodDto(toolAnalyticsToolSchema) {}

/** A tool ranked by how often it failed. */
export class ToolAnalyticsFailingToolDto extends createZodDto(toolAnalyticsFailingToolSchema) {}

/** One MCP server's tools. */
export class ToolAnalyticsServerDto extends createZodDto(toolAnalyticsServerSchema) {}

/** The tools the agents and bots called over a range. */
export class ToolAnalyticsResponseDto extends createZodDto(toolAnalyticsResponseSchema) {}
