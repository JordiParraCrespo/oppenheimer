import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const WINDOWS = ['five_hour', 'seven_day'] as const;
const PACE_STATUSES = ['runsOut', 'doesNotRunOut', 'ranOut', 'notMeasured'] as const;
const PACE_GAPS = ['noReading', 'noReset', 'windowEnded', 'tooEarly', 'stale'] as const;

/** One account's window over the range. */
export class LimitSeriesDto {
  @ApiProperty({
    format: 'uuid',
    description: 'The host the agent ran on: an account, until accounts exist.',
  })
  hostId!: string;

  @ApiProperty({ example: 'claude-code' })
  agent!: string;

  @ApiProperty({ enum: WINDOWS })
  window!: (typeof WINDOWS)[number];

  @ApiProperty({
    type: 'array',
    items: { type: 'number', nullable: true },
    description:
      'Percent used per bucket of `buckets`: the highest reading in it, or the level carried while the window lasts, 0 once it reset with nothing read since; null before the first reading and after now.',
  })
  values!: (number | null)[];

  @ApiProperty({
    type: [Number],
    description: 'When a window reset in the range, epoch milliseconds.',
  })
  resets!: number[];

  @ApiProperty({ description: 'Windows live in the range.' })
  windows!: number;

  @ApiProperty({ description: 'Of them, those that reached 100%.' })
  windowsFull!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Epoch milliseconds the curve is measured from; null with no reading.',
  })
  measuredFrom!: number | null;
}

/** One account's weekly window as of its last reading. */
export class LimitPaceDto {
  @ApiProperty({ format: 'uuid' })
  hostId!: string;

  @ApiProperty()
  agent!: string;

  @ApiProperty({ enum: PACE_STATUSES })
  status!: (typeof PACE_STATUSES)[number];

  @ApiPropertyOptional({
    nullable: true,
    enum: PACE_GAPS,
    description:
      'Why there is no pace: no reading, no reset time from the agent, the window ended after its last reading, or under an hour into it.',
  })
  gap!: (typeof PACE_GAPS)[number] | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  usedPercent!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Epoch milliseconds.' })
  observedAt!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Epoch milliseconds.' })
  windowStartsAt!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Epoch milliseconds.' })
  resetsAt!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Percentage points a day.' })
  perDay!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'The use at the reset at this pace.',
  })
  projectedPercent!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'When it reaches 100% at this pace, or when it did; epoch milliseconds.',
  })
  runsOutAt!: number | null;
}

/** The plan's windows over a range. */
export class LimitAnalyticsResponseDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty()
  timeZone!: string;

  @ApiProperty({ type: [String] })
  days!: string[];

  @ApiProperty({ description: 'When it was read, epoch milliseconds.' })
  now!: number;

  @ApiProperty({ type: [Number], description: 'Each bucket’s start, epoch milliseconds.' })
  buckets!: number[];

  @ApiProperty({
    type: [LimitSeriesDto],
    description: 'The 5-hour windows first, then the weekly.',
  })
  series!: LimitSeriesDto[];

  @ApiProperty({ type: [LimitPaceDto], description: 'One per account reporting a weekly window.' })
  pace!: LimitPaceDto[];
}
