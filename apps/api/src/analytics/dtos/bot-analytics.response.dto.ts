import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BOT_DECISION_KINDS,
  BOT_TURN_FAILURES,
  BOT_TURN_ORIGINS,
  type BotAnalyticsSkipReason,
  type BotDecisionKind,
  type BotTurnFailure,
  type BotTurnOrigin,
} from '@oppenheimer/shared';
import { AUTOMATION_SKIP_REASONS } from '@oppenheimer/shared/automations';

const SKIP_REASONS = [...AUTOMATION_SKIP_REASONS, 'expired'];

/** The range's headline figures. */
export class BotAnalyticsTotalsDto {
  @ApiProperty({ description: 'Bot turns that ended in the range, however they ended.' })
  turns!: number;

  @ApiProperty()
  completed!: number;

  @ApiProperty()
  cancelled!: number;

  @ApiProperty()
  failed!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Completed turns over every turn that ended, 0 to 1; null when none ended.',
  })
  endedWell!: number | null;

  @ApiProperty({
    description: 'Tokens the bots spent, in turns and outside them: input, output and cache.',
  })
  tokens!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'What those tokens cost at API prices; null when none of them has a price.',
  })
  costUsd!: number | null;

  @ApiProperty({ description: 'Tokens of models with no price, left out of the cost.' })
  unpricedTokens!: number;

  @ApiProperty({ type: [String] })
  unpricedModels!: string[];

  @ApiProperty()
  toolCalls!: number;

  @ApiProperty({ description: 'Tool calls that answered with an error.' })
  toolErrors!: number;

  @ApiProperty({ description: 'Permission cards the bots put to you.' })
  approvalsAsked!: number;

  @ApiProperty({ description: 'Of those, approved (a call approved that then failed included).' })
  approvalsApproved!: number;

  @ApiProperty({ description: 'Cards of questions and forms the bots put to you.' })
  questionsAsked!: number;

  @ApiProperty({ description: 'Cards you answered: neither expired nor cleared with the chat.' })
  decided!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Median milliseconds from a card asked to your answer; null when none decided.',
  })
  decideMedianMs!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'The 75th percentile.' })
  decideP75Ms!: number | null;

  @ApiProperty({ description: 'Goals that ended in the range, however they ended.' })
  goalsEnded!: number;

  @ApiProperty()
  goalsMet!: number;

  @ApiProperty({ description: 'Runs of every automation, bots’ and sessions’, that fired.' })
  automationRuns!: number;

  @ApiProperty()
  automationRunsSkipped!: number;

  @ApiProperty()
  automationRunsFailed!: number;

  @ApiProperty({ description: 'Artifacts made in the range that the workspace still keeps.' })
  artifactsKept!: number;
}

export class BotAnalyticsWokeDto {
  @ApiProperty({ enum: BOT_TURN_ORIGINS })
  origin!: BotTurnOrigin;

  @ApiProperty({ type: [Number], description: 'Turns per day of `days`.' })
  turns!: number[];
}

export class BotAnalyticsEndingDto {
  @ApiProperty({ enum: ['completed', 'cancelled', 'failed'] })
  status!: 'completed' | 'cancelled' | 'failed';

  @ApiPropertyOptional({ nullable: true, enum: BOT_TURN_FAILURES })
  failure!: BotTurnFailure | null;

  @ApiProperty()
  turns!: number;
}

export class BotAnalyticsWaitingDto {
  @ApiProperty({ format: 'uuid' })
  botId!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  botName!: string | null;

  @ApiProperty({ enum: BOT_DECISION_KINDS })
  kind!: BotDecisionKind;

  @ApiProperty({ description: 'The tool that asked; a card of questions or a form is its own.' })
  tool!: string;

  @ApiProperty()
  asked!: number;

  @ApiProperty()
  approved!: number;

  @ApiProperty()
  decided!: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  medianDecideMs!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  p75DecideMs!: number | null;

  @ApiProperty({
    description:
      'A permission approved every time, often enough to be a candidate for "auto", of a tool the person can allow (never one decided call by call).',
  })
  alwaysApproved!: boolean;
}

export class BotAnalyticsRunsByDayDto {
  @ApiProperty({ type: [Number] })
  dispatched!: number[];

  @ApiProperty({ type: [Number] })
  skipped!: number[];

  @ApiProperty({ type: [Number] })
  failed!: number[];
}

export class BotAnalyticsSkipDto {
  @ApiProperty({ enum: SKIP_REASONS })
  reason!: BotAnalyticsSkipReason;

  @ApiProperty()
  runs!: number;
}

export class BotAnalyticsAutomationDto {
  @ApiProperty({ format: 'uuid' })
  automationId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ['bot', 'session'] })
  target!: 'bot' | 'session';

  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' })
  botId!: string | null;

  @ApiProperty()
  deleted!: boolean;

  @ApiProperty()
  dispatched!: number;

  @ApiProperty()
  skipped!: number;

  @ApiProperty()
  failed!: number;

  @ApiProperty({
    type: [BotAnalyticsSkipDto],
    description: 'Why its runs were skipped, most first.',
  })
  skips!: BotAnalyticsSkipDto[];
}

export class BotAnalyticsRowDto {
  @ApiProperty({ format: 'uuid' })
  botId!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Null for a bot the workspace no longer has.',
  })
  name!: string | null;

  @ApiProperty()
  turns!: number;

  @ApiProperty()
  completed!: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  endedWell!: number | null;

  @ApiProperty()
  tokens!: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  costUsd!: number | null;

  @ApiProperty()
  unpricedTokens!: number;

  @ApiProperty()
  toolCalls!: number;

  @ApiProperty({ description: 'Cards it put to you: permissions, questions and forms.' })
  asked!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Median milliseconds its turns ran; null when none ran.',
  })
  turnMedianMs!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  turnP75Ms!: number | null;
}

export class BotAnalyticsResponseDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty()
  timeZone!: string;

  @ApiProperty({
    type: [String],
    description: 'Every day of the range; every `…ByDay` follows it.',
  })
  days!: string[];

  @ApiProperty({ description: 'Bots the workspace has now.' })
  bots!: number;

  @ApiProperty({ type: BotAnalyticsTotalsDto })
  totals!: BotAnalyticsTotalsDto;

  @ApiProperty({
    type: [BotAnalyticsWokeDto],
    description: 'Turns per day by what woke the bot; an origin with no turn is left out.',
  })
  wokeByDay!: BotAnalyticsWokeDto[];

  @ApiProperty({
    type: [BotAnalyticsEndingDto],
    description: 'Completed, cancelled, then failed by reason, most first.',
  })
  endings!: BotAnalyticsEndingDto[];

  @ApiProperty({
    type: [BotAnalyticsWaitingDto],
    description: 'Each bot’s cards by tool, most asked first.',
  })
  waiting!: BotAnalyticsWaitingDto[];

  @ApiProperty({ type: BotAnalyticsRunsByDayDto })
  runsByDay!: BotAnalyticsRunsByDayDto;

  @ApiProperty({ type: [BotAnalyticsAutomationDto], description: 'Most runs first.' })
  automations!: BotAnalyticsAutomationDto[];

  @ApiProperty({ type: [BotAnalyticsRowDto], description: 'Each bot with turns, most first.' })
  rows!: BotAnalyticsRowDto[];
}
