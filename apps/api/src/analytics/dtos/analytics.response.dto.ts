import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ANALYTICS_SOURCES, type AnalyticsSource } from '@oppenheimer/shared';

/** The figures every row of Analytics carries. */
export class AnalyticsTotalsDto {
  @ApiProperty({
    description: 'Seconds the tab was in front, focused, with input within your idle threshold.',
  })
  attendedSeconds!: number;

  @ApiProperty({ description: 'Seconds a session’s tab was in front.' })
  openSeconds!: number;

  @ApiProperty({
    description:
      'Input plus output tokens the agents spent, and on the range’s totals the bots too (see `bySource`).',
  })
  tokens!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'What those tokens would cost at API list prices, in US dollars; null when there were tokens and none of their models has a price.',
  })
  costUsd!: number | null;

  @ApiProperty({
    description: 'Input plus output tokens of models the price table has no row for.',
  })
  unpricedTokens!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'Percentage points of a 5-hour plan window spent; null when no account behind the row reports its limits.',
  })
  fiveHourPercent!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'Percentage points of the weekly plan window spent; null when no account behind the row reports its limits.',
  })
  sevenDayPercent!: number | null;

  @ApiProperty({ description: 'Tool calls the agents made, and on the range’s totals the bots’.' })
  toolCalls!: number;
}

/** One source's spend over the range, in the sessions' token convention. */
export class AnalyticsSourceFiguresDto {
  @ApiProperty({ description: 'Input plus output.' })
  tokens!: number;

  @ApiProperty({ description: 'Fresh input: cache reads and writes are apart.' })
  inputTokens!: number;

  @ApiProperty()
  outputTokens!: number;

  @ApiProperty()
  cacheReadTokens!: number;

  @ApiProperty()
  cacheWriteTokens!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'At API list prices; null when there were tokens and none had a price.',
  })
  costUsd!: number | null;

  @ApiProperty({ description: 'Input plus output of models with no price.' })
  unpricedTokens!: number;

  @ApiProperty({
    description:
      'A session’s model responses, or a bot’s assistant messages in its chat: the two are not the same unit, so they are drawn apart.',
  })
  messages!: number;

  @ApiProperty()
  toolCalls!: number;

  @ApiProperty({
    type: [Number],
    description: 'Input plus output per day, in the order of `days`.',
  })
  tokensByDay!: number[];

  @ApiProperty({ type: [Number], description: 'Priced tokens only, per day.' })
  costByDay!: number[];
}

/** The range's spend split by where it came from. */
export class AnalyticsBySourceDto {
  @ApiProperty({ type: AnalyticsSourceFiguresDto, description: 'The agents in sessions.' })
  sessions!: AnalyticsSourceFiguresDto;

  @ApiPropertyOptional({
    nullable: true,
    type: AnalyticsSourceFiguresDto,
    description:
      'The bots, from their ledger; null when a project is picked, since bots have none.',
  })
  bots!: AnalyticsSourceFiguresDto | null;
}

/** One source's part of a model's work. */
export class AnalyticsModelSourceDto {
  @ApiProperty({ description: 'Input plus output.' })
  tokens!: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  costUsd!: number | null;

  @ApiProperty({ description: 'Model responses for sessions; assistant messages for bots.' })
  messages!: number;
}

/** A model's work split by source. */
export class AnalyticsModelSourcesDto {
  @ApiProperty({ type: AnalyticsModelSourceDto })
  sessions!: AnalyticsModelSourceDto;

  @ApiProperty({ type: AnalyticsModelSourceDto })
  bots!: AnalyticsModelSourceDto;
}

/** One session's figures. */
export class AnalyticsSessionDto extends AnalyticsTotalsDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty({ example: 'claude-code' })
  agent!: string;

  @ApiProperty({ type: [String], description: 'The tasks that hold the session.' })
  taskIds!: string[];
}

/** One project's figures: its sessions'. */
export class AnalyticsProjectDto extends AnalyticsTotalsDto {
  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty({ description: 'Sessions counted.' })
  sessions!: number;
}

/** One task's figures: its sessions'. */
export class AnalyticsTaskDto extends AnalyticsTotalsDto {
  @ApiProperty({ format: 'uuid' })
  taskId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ description: 'Sessions counted.' })
  sessions!: number;
}

/** One model's tokens. */
export class AnalyticsModelDto {
  @ApiProperty({ description: 'As the agent wrote it.', example: 'claude-opus-5-5' })
  model!: string;

  @ApiProperty({ description: 'Input not read from the cache.' })
  inputTokens!: number;

  @ApiProperty()
  outputTokens!: number;

  @ApiProperty()
  cacheReadTokens!: number;

  @ApiProperty()
  cacheWriteTokens!: number;

  @ApiProperty({ description: 'Input plus output.' })
  tokens!: number;

  @ApiProperty({
    type: [Number],
    description: 'Input plus output per day, in the order of `days`.',
  })
  tokensByDay!: number[];

  @ApiProperty({ type: [Number], description: 'Priced tokens per day, in the order of `days`.' })
  costByDay!: number[];

  @ApiProperty({
    type: 'array',
    items: { type: 'number', nullable: true },
    description:
      'Cache reads as a share of all input (fresh, cache read and cache write) per day, 0 to 1; null on a day with no input.',
  })
  cacheHitByDay!: (number | null)[];

  @ApiProperty({
    description: 'Messages the model wrote in sessions; the bots’ are in `sources.bots`.',
  })
  messages!: number;

  @ApiProperty({ description: 'Sessions that used it.' })
  sessions!: number;

  @ApiProperty({
    type: [String],
    description: 'The session agents that ran it.',
    example: ['claude-code'],
  })
  agents!: string[];

  @ApiProperty({ description: 'Bots that ran it.' })
  bots!: number;

  @ApiProperty({ type: AnalyticsModelSourcesDto })
  sources!: AnalyticsModelSourcesDto;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'At API list prices; null when the price table has no row for it.',
  })
  costUsd!: number | null;
}

/** One tool's calls. */
export class AnalyticsToolDto {
  @ApiProperty({
    enum: ANALYTICS_SOURCES,
    description: 'Whose tool: an agent’s in a session, or a bot’s own.',
  })
  source!: AnalyticsSource;

  @ApiProperty({
    description: 'As the agent calls it; an MCP tool keeps `mcp__server__tool`.',
    example: 'Bash',
  })
  tool!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'The MCP server of an MCP tool.',
  })
  server!: string | null;

  @ApiProperty()
  calls!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Calls whose result was an error; null when the agent did not say.',
  })
  errors!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Calls in the range before; null without `compare=true`.',
  })
  previousCalls!: number | null;
}

/** A person's analytics over a range. */
export class AnalyticsResponseDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty()
  timeZone!: string;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' })
  projectId!: string | null;

  @ApiProperty({
    type: [String],
    description: 'Every day of the range, `YYYY-MM-DD`; every `…ByDay` follows it.',
  })
  days!: string[];

  @ApiProperty({
    type: AnalyticsTotalsDto,
    description:
      'Sessions and bots together; attended and open time and the plan’s share are the sessions’ alone.',
  })
  totals!: AnalyticsTotalsDto;

  @ApiProperty({ type: AnalyticsBySourceDto })
  bySource!: AnalyticsBySourceDto;

  @ApiProperty({
    description:
      'Whether the bots were left out because a project is picked: a bot has no project.',
  })
  botsLeftOut!: boolean;

  @ApiProperty({ type: [Number] })
  openByDay!: number[];

  @ApiProperty({ type: [Number] })
  attendedByDay!: number[];

  @ApiProperty({ type: [Number] })
  tokensByDay!: number[];

  @ApiProperty({ type: [Number], description: 'Priced tokens only.' })
  costByDay!: number[];

  @ApiProperty({
    type: [Number],
    description:
      "The sessions' messages by the clock hour they were written in: 24 entries, 0 to 23, in the range's timezone.",
  })
  messagesByHour!: number[];

  @ApiProperty({
    type: [String],
    description: 'Models whose tokens have no price, for the price table to learn.',
  })
  unpricedModels!: string[];

  @ApiProperty({ type: [AnalyticsModelDto], description: 'Most tokens first.' })
  models!: AnalyticsModelDto[];

  @ApiProperty({ type: [AnalyticsToolDto], description: 'Most calls first.' })
  tools!: AnalyticsToolDto[];

  @ApiProperty({
    type: [AnalyticsSessionDto],
    description: 'Most attended first, then most expensive; at most 500.',
  })
  sessions!: AnalyticsSessionDto[];

  @ApiProperty({ description: 'Whether more sessions counted than `sessions` lists.' })
  sessionsTruncated!: boolean;

  @ApiProperty({ type: [AnalyticsProjectDto], description: 'Most attended first.' })
  projects!: AnalyticsProjectDto[];

  @ApiProperty({ type: [AnalyticsTaskDto], description: 'Most attended first.' })
  tasks!: AnalyticsTaskDto[];

  @ApiPropertyOptional({
    nullable: true,
    type: AnalyticsTotalsDto,
    description: 'The range before; null without `compare=true`.',
  })
  previous!: AnalyticsTotalsDto | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date' })
  previousFrom!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date' })
  previousTo!: string | null;
}
