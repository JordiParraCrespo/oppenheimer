import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { nullableEnum } from '@oppenheimer/backend-core';
import {
  AUTOMATION_PAUSED_REASONS,
  AUTOMATION_RUN_CAUSES,
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_SKIP_REASONS,
  type AutomationPausedReason,
  type AutomationRunCause,
  type AutomationRunStatus,
  type AutomationSkipReason,
  ROUTINE_NOTICE_OUTCOMES,
  ROUTINE_RUN_REPORTS,
  type RoutineNoticeOutcome,
  type RoutineRunReport,
} from '@oppenheimer/shared/automations';
import { AUTOMATION_STATUSES, type AutomationStatus } from '../domain/automation-status.policy';
import {
  AutomationRunSummaryResponseDto,
  AutomationTriggerResponseDto,
} from './automation.response.dto';
import { RoutineWebhookResponseDto } from './routine-webhook.response.dto';

/**
 * One run of a routine as its card's history reads it: whether it ran, how its
 * turn ended for the person, and what became of the notices it sent, each its
 * own field. Nothing the event or the bot said is carried.
 */
export class BotRoutineRunResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: AUTOMATION_RUN_STATUSES })
  status!: AutomationRunStatus;

  @ApiPropertyOptional(nullableEnum(AUTOMATION_SKIP_REASONS))
  skipReason!: AutomationSkipReason | null;

  @ApiProperty({ enum: AUTOMATION_RUN_CAUSES })
  cause!: AutomationRunCause;

  @ApiPropertyOptional({
    ...nullableEnum(ROUTINE_RUN_REPORTS),
    description:
      'A completed turn: `replied` when it wrote in the chat, `quiet` when it wrote nothing. Null otherwise.',
  })
  report!: RoutineRunReport | null;

  @ApiPropertyOptional({
    ...nullableEnum(ROUTINE_NOTICE_OUTCOMES),
    description:
      '`sent` once an Inbox notice was stored, `failed` when every one it tried was refused; null when it sent none.',
  })
  notice!: RoutineNoticeOutcome | null;

  @ApiProperty()
  createdAt!: Date;
}

/**
 * One of a bot's routines as its Routines tab reads it: what it is told, when
 * it runs, whether it is on, and how it last went.
 * Where and how it runs are its bot's, so it has no host, agent or project.
 */
export class BotRoutineResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'The bot that runs it.' })
  botId!: string;

  @ApiProperty({ example: 'Morning PR digest' })
  name!: string;

  @ApiProperty({ description: 'What the bot is told each time it runs.' })
  prompt!: string;

  @ApiProperty({
    enum: AUTOMATION_STATUSES,
    description: '`running` while a run is queued or its turn runs, else `active` or `paused`.',
  })
  status!: AutomationStatus;

  @ApiPropertyOptional(nullableEnum(AUTOMATION_PAUSED_REASONS))
  pausedReason!: AutomationPausedReason | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Date,
    description: 'The earliest next slot of its schedules. Null when paused or event-only.',
  })
  nextRunAt!: Date | null;

  @ApiProperty({ type: [AutomationTriggerResponseDto] })
  triggers!: AutomationTriggerResponseDto[];

  @ApiPropertyOptional({
    nullable: true,
    type: AutomationRunSummaryResponseDto,
    description: 'Its latest run over the listed window; null when it has none.',
  })
  lastRun!: AutomationRunSummaryResponseDto | null;

  @ApiProperty({
    type: [BotRoutineRunResponseDto],
    description:
      'Its latest runs over the listed window, newest first, at most six: skipped and expired ones included.',
  })
  recentRuns!: BotRoutineRunResponseDto[];

  @ApiPropertyOptional({
    nullable: true,
    type: RoutineWebhookResponseDto,
    description:
      'Its webhook URL, once one is issued; null without one. Only a routine with a webhook trigger can have one.',
  })
  webhook!: RoutineWebhookResponseDto | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
