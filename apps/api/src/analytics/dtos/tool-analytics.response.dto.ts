import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ANALYTICS_SOURCES,
  type AnalyticsSource,
  TOOL_FAILURE_RATE_MIN_CALLS,
} from '@oppenheimer/shared';
import { TOOL_RANKED_ROWS } from '../domain/tool-analytics.policy';

/** Calls, and how many failed. */
export class ToolCallsDto {
  @ApiProperty()
  calls!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Calls whose result was an error; null when no agent behind them said.',
  })
  errors!: number | null;

  @ApiProperty({
    description: 'Calls whose agent said whether they failed: what a failure rate divides by.',
  })
  measuredCalls!: number;
}

/** The range's calls, split by source. */
export class ToolCallsBySourceDto {
  @ApiProperty({ type: ToolCallsDto })
  sessions!: ToolCallsDto;

  @ApiPropertyOptional({
    nullable: true,
    type: ToolCallsDto,
    description: 'Null when a project is picked: a bot has no project.',
  })
  bots!: ToolCallsDto | null;
}

/** Calls per day, split by source. */
export class ToolCallsByDayDto {
  @ApiProperty({ type: [Number] })
  sessions!: number[];

  @ApiPropertyOptional({ nullable: true, type: [Number] })
  bots!: number[] | null;
}

/** The range's headline. */
export class ToolAnalyticsTotalsDto extends ToolCallsDto {
  @ApiProperty({ description: 'Tools called.' })
  tools!: number;

  @ApiProperty({ description: 'Tools called in the range and not in the one before.' })
  newTools!: number;

  @ApiProperty({ description: 'Calls in the range before.' })
  previousCalls!: number;
}

/** One tool of one source. */
export class ToolAnalyticsToolDto extends ToolCallsDto {
  @ApiProperty({
    enum: ANALYTICS_SOURCES,
    description: 'An agent’s tool in a session, or a bot’s own.',
  })
  source!: AnalyticsSource;

  @ApiProperty({ description: 'As called; an agent’s MCP tool keeps `mcp__server__tool`.' })
  tool!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'The MCP server of an agent’s MCP tool; null for an agent’s own tools and every bot’s.',
  })
  server!: string | null;

  @ApiProperty({ description: 'Calls in the range before; 0 for a tool that appeared.' })
  previousCalls!: number;
}

/** A tool ranked by how often it failed. */
export class ToolAnalyticsFailingToolDto extends ToolAnalyticsToolDto {
  @ApiProperty({
    description: 'Failures over the calls whose agent reported them, 0 to 1.',
    example: 0.25,
  })
  rate!: number;
}

/** One MCP server's tools. */
export class ToolAnalyticsServerDto extends ToolCallsDto {
  @ApiProperty()
  server!: string;

  @ApiProperty({ description: 'Its tools called.' })
  tools!: number;

  @ApiProperty({ type: [Number] })
  callsByDay!: number[];
}

/** The tools the agents and bots called over a range. */
export class ToolAnalyticsResponseDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty()
  timeZone!: string;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' })
  projectId!: string | null;

  @ApiProperty({ format: 'date', description: 'The range before starts here.' })
  previousFrom!: string;

  @ApiProperty({ format: 'date' })
  previousTo!: string;

  @ApiProperty({ description: 'Whether the bots were left out because a project is picked.' })
  botsLeftOut!: boolean;

  @ApiProperty({ type: [String], description: 'Every day of the range, `YYYY-MM-DD`.' })
  days!: string[];

  @ApiProperty({ type: ToolAnalyticsTotalsDto })
  totals!: ToolAnalyticsTotalsDto;

  @ApiProperty({ type: ToolCallsBySourceDto })
  bySource!: ToolCallsBySourceDto;

  @ApiProperty({ type: ToolCallsByDayDto })
  callsByDay!: ToolCallsByDayDto;

  @ApiProperty({ type: [Number], description: 'Reported failures per day, both sources.' })
  errorsByDay!: number[];

  @ApiProperty({
    type: [ToolAnalyticsToolDto],
    description: `At most ${TOOL_RANKED_ROWS} tools whose calls grew most against the range before, a tool that appeared by all its calls. Every tool is \`GET /analytics/tools/breakdown\`.`,
  })
  grown!: ToolAnalyticsToolDto[];

  @ApiProperty({
    type: [ToolAnalyticsFailingToolDto],
    description: `At most ${TOOL_RANKED_ROWS} tools by the share of their reported calls that failed, of those with at least ${TOOL_FAILURE_RATE_MIN_CALLS} reported calls and a failure.`,
  })
  failing!: ToolAnalyticsFailingToolDto[];

  @ApiProperty({ type: [ToolAnalyticsServerDto], description: 'Most calls first.' })
  servers!: ToolAnalyticsServerDto[];
}
