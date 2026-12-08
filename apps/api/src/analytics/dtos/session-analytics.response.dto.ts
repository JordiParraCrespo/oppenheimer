import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SESSION_PLACES, type SessionPlace } from '@oppenheimer/shared';
import { SESSION_ORIGINS, type SessionOrigin } from '../../sessions/domain/session-turn.policy';

/** The range's headline figures. */
export class SessionAnalyticsTotalsDto {
  @ApiProperty({
    description:
      'Sessions that lived in the range: requested in it, active in it, or still running through it.',
  })
  sessions!: number;

  @ApiProperty({ description: 'Sessions requested in the range.' })
  started!: number;

  @ApiProperty({ description: 'Starts that failed before the agent ran.' })
  failedStarts!: number;

  @ApiProperty({
    description: 'Times an agent was started again in the same session (`session.restarted`).',
  })
  restarts!: number;

  @ApiProperty({
    description:
      'Sessions whose agent reported a state in the range; the time figures cover these.',
  })
  measuredSessions!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Seconds the agents were working; null when no agent reported a state.',
  })
  workingSeconds!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Seconds the agents were blocked on you: a question or a permission.',
  })
  blockedSeconds!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Seconds the agents sat at their prompt, idle or done.',
  })
  idleSeconds!: number | null;

  @ApiProperty({
    description: 'Waits that began in the range and ended with the agent working again.',
  })
  answers!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Median seconds from an agent becoming blocked to it working again.',
  })
  answerMedianSeconds!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'The 75th percentile of the same.',
  })
  answerP75Seconds!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'Sessions per task, over the tasks holding any of these sessions; null when none does.',
  })
  sessionsPerTask!: number | null;

  @ApiProperty({ description: 'Tasks holding any of these sessions.' })
  tasks!: number;

  @ApiProperty({
    description: 'Distinct pull requests the agents began following in the range (`pull.watched`).',
  })
  pullsFollowed!: number;
}

export class SessionWaitingDayDto {
  @ApiPropertyOptional({ nullable: true, type: Number })
  medianSeconds!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  p75Seconds!: number | null;

  @ApiProperty({ description: 'Answered waits that began that day.' })
  answers!: number;
}

export class SessionSlowestHourDto {
  @ApiProperty({
    minimum: 0,
    maximum: 23,
    description: 'The clock hour the waits began in, in `timeZone`.',
  })
  hour!: number;

  @ApiProperty()
  medianSeconds!: number;

  @ApiProperty()
  answers!: number;
}

export class SessionStartsByDayDto {
  @ApiProperty({ type: [Number], description: 'Started by you.' })
  person!: number[];

  @ApiProperty({ type: [Number] })
  automation!: number[];

  @ApiProperty({ type: [Number] })
  review!: number[];

  @ApiProperty({ type: [Number] })
  bot!: number[];

  @ApiProperty({ type: [Number], description: 'Starts that failed, by the day they failed.' })
  failed!: number[];
}

export class SessionAgentStartsDto {
  @ApiProperty({ example: 'claude-code' })
  agent!: string;

  @ApiProperty()
  started!: number;

  @ApiProperty()
  failed!: number;
}

export class SessionPlaceCountDto {
  @ApiProperty({ enum: SESSION_PLACES })
  place!: SessionPlace;

  @ApiProperty()
  sessions!: number;
}

export class SessionHostCountDto {
  @ApiProperty({ format: 'uuid' })
  hostId!: string;

  @ApiProperty()
  sessions!: number;

  @ApiProperty()
  workingSeconds!: number;
}

/** The figures a session, project or task row carries. */
export class SessionAnalyticsFiguresDto {
  @ApiProperty({
    description:
      'Seconds of the range from the request (or the range’s start) to the close, the range’s end or now.',
  })
  durationSeconds!: number;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Null when not measured.' })
  workingSeconds!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Null when not measured.' })
  blockedSeconds!: number | null;

  @ApiProperty()
  restarts!: number;

  @ApiProperty()
  pullsFollowed!: number;

  @ApiProperty({ description: 'Your attended seconds on it.' })
  attendedSeconds!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'At API list prices, US dollars; null when no tokens were reported or none has a price.',
  })
  costUsd!: number | null;
}

export class SessionAnalyticsSessionDto extends SessionAnalyticsFiguresDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' })
  hostId!: string | null;

  @ApiProperty({ example: 'claude-code' })
  agent!: string;

  @ApiProperty({ enum: SESSION_PLACES })
  place!: SessionPlace;

  @ApiProperty({ enum: SESSION_ORIGINS })
  origin!: SessionOrigin;

  @ApiProperty({ type: [String] })
  taskIds!: string[];

  @ApiProperty()
  failedStarts!: number;
}

export class SessionAnalyticsProjectDto extends SessionAnalyticsFiguresDto {
  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty()
  sessions!: number;
}

export class SessionAnalyticsTaskDto extends SessionAnalyticsFiguresDto {
  @ApiProperty({ format: 'uuid' })
  taskId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  sessions!: number;
}

/** `GET /analytics/sessions`: what the sessions did over a range of the reader's days. */
export class SessionAnalyticsResponseDto {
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
    description: 'Every day of the range; every `…ByDay` follows it.',
  })
  days!: string[];

  @ApiProperty({
    description:
      'More sessions lived in the range than one read takes; the figures cover the most recently active.',
  })
  truncated!: boolean;

  @ApiProperty({ type: SessionAnalyticsTotalsDto })
  totals!: SessionAnalyticsTotalsDto;

  @ApiProperty({ type: [Number], description: 'Seconds working per day.' })
  workingByDay!: number[];

  @ApiProperty({ type: [Number], description: 'Seconds blocked on you per day.' })
  blockedByDay!: number[];

  @ApiProperty({ type: [Number], description: 'Seconds at the prompt per day.' })
  idleByDay!: number[];

  @ApiProperty({
    type: [SessionWaitingDayDto],
    description: 'Answer times of the waits that began each day.',
  })
  waitingByDay!: SessionWaitingDayDto[];

  @ApiPropertyOptional({
    nullable: true,
    type: SessionSlowestHourDto,
    description: 'Null with too few answers in any hour.',
  })
  slowestHour!: SessionSlowestHourDto | null;

  @ApiProperty({ type: SessionStartsByDayDto })
  startsByDay!: SessionStartsByDayDto;

  @ApiProperty({ type: [SessionAgentStartsDto] })
  agents!: SessionAgentStartsDto[];

  @ApiProperty({ type: [SessionPlaceCountDto] })
  places!: SessionPlaceCountDto[];

  @ApiProperty({
    type: [SessionHostCountDto],
    description: 'Cloud sessions run on no host and are not here.',
  })
  hosts!: SessionHostCountDto[];

  @ApiProperty({ type: [SessionAnalyticsSessionDto] })
  sessions!: SessionAnalyticsSessionDto[];

  @ApiProperty({ type: [SessionAnalyticsProjectDto] })
  projects!: SessionAnalyticsProjectDto[];

  @ApiProperty({ type: [SessionAnalyticsTaskDto] })
  tasks!: SessionAnalyticsTaskDto[];
}
