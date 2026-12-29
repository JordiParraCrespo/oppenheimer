import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { nullableEnum } from '@oppenheimer/backend-core';
import {
  AUTOMATION_PAUSED_REASONS,
  AUTOMATION_PERMISSIONS,
  AUTOMATION_PLACES,
  AUTOMATION_RUN_STATUSES,
  type AutomationPausedReason,
  type AutomationPermission,
  type AutomationPlace,
  type AutomationRunStatus,
  GITHUB_EVENT_TYPES,
  GMAIL_EVENT_TYPES,
  SCHEDULE_FREQUENCIES,
  type ScheduleFrequency,
  SLACK_EVENT_TYPES,
  TRIGGER_SOURCES,
  type TriggerSource,
  WEBHOOK_EVENT_TYPES,
} from '@oppenheimer/shared/automations';
import { AUTOMATION_STATUSES, type AutomationStatus } from '../domain/automation-status.policy';

export class AutomationRepositoryResponseDto {
  @ApiProperty({ format: 'uuid', description: 'The installation its tokens are minted through.' })
  installationId!: string;

  @ApiProperty({
    description: 'GitHub’s repository id, as a string (a bigint).',
    example: '821374923',
  })
  githubRepoId!: string;

  @ApiProperty({
    description: '`owner/repo`, as it was when the revision was saved.',
    example: 'acme/xrp-mobile',
  })
  fullName!: string;
}

export class AutomationRevisionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    description: 'Numbered from 1; each save that changes what a run executes adds one.',
  })
  number!: number;

  @ApiProperty({
    enum: AUTOMATION_PLACES,
    description:
      'Where each run’s session runs: on the host, in Claude Code’s cloud started from the host, or at a vendor with no host',
  })
  place!: AutomationPlace;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description: 'The host a run starts on or from; null at a vendor',
  })
  hostId!: string | null;

  @ApiProperty({ example: 'claude-code' })
  agent!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  model!: string | null;

  @ApiProperty({ enum: AUTOMATION_PERMISSIONS })
  permission!: AutomationPermission;

  @ApiPropertyOptional({ nullable: true, type: String })
  effort!: string | null;

  @ApiProperty({ description: 'The instructions every run is given.' })
  prompt!: string;

  @ApiProperty({ type: [AutomationRepositoryResponseDto] })
  repositories!: AutomationRepositoryResponseDto[];

  @ApiProperty()
  createdAt!: Date;
}

export class TriggerFilterResponseDto {
  @ApiProperty({ enum: ['any', 'equals'] })
  op!: 'any' | 'equals';

  @ApiPropertyOptional({ description: 'The branch or label, when `op` is `equals`.' })
  value?: string;
}

export class GmailTrackResponseDto {
  @ApiProperty({ description: 'The words right before an item’s id in a mail.' })
  keyAfter!: string;

  @ApiProperty({
    type: [String],
    description: 'The states an item can be in, most advanced first.',
  })
  states!: string[];

  @ApiProperty({ description: 'How many days back a catch-up reads.' })
  reconcileDays!: number;
}

export class ScheduleResponseDto {
  @ApiProperty({ enum: SCHEDULE_FREQUENCIES })
  frequency!: ScheduleFrequency;

  @ApiProperty({ minimum: 0, maximum: 23 })
  hour!: number;

  @ApiProperty({ minimum: 0, maximum: 59 })
  minute!: number;

  @ApiPropertyOptional({ type: [Number], description: 'Weekly: 0 = Sunday … 6 = Saturday.' })
  days?: number[];

  @ApiPropertyOptional({ minimum: 1, maximum: 28 })
  dayOfMonth?: number;

  @ApiPropertyOptional({ description: 'Once: the local date, `YYYY-MM-DD`.' })
  date?: string;

  @ApiPropertyOptional({
    description:
      'Cron: five fields (minute hour day-of-month month day-of-week) read in `timezone`, with `L`, `LW`, `d#n` and `dL`. A bot routine only.',
    example: '*/15 9-17 * * 1-5',
  })
  expression?: string;

  @ApiProperty({ description: 'The IANA zone the wall time is in.', example: 'Europe/Madrid' })
  timezone!: string;
}

export class AutomationTriggerResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'The card’s place in the editor, from 0.' })
  position!: number;

  @ApiProperty({ enum: TRIGGER_SOURCES })
  source!: TriggerSource;

  // The enum is the contract: a trigger is written only through the catalog
  // (`externalEventDefinition`), so a stored event is always one of these.
  @ApiProperty({
    enum: [
      'schedule',
      ...GITHUB_EVENT_TYPES,
      ...GMAIL_EVENT_TYPES,
      ...WEBHOOK_EVENT_TYPES,
      ...SLACK_EVENT_TYPES,
    ],
    description:
      '`schedule`, `webhook_received`, or the catalog event (`pr_opened`, `push`, `mail_received`, `channel_message`, …).',
  })
  event!: string;

  @ApiPropertyOptional({ type: ScheduleResponseDto })
  schedule?: ScheduleResponseDto;

  @ApiPropertyOptional({ type: [String], description: 'GitHub: the repositories it listens on.' })
  repositories?: string[];

  @ApiPropertyOptional({ type: TriggerFilterResponseDto })
  filter?: TriggerFilterResponseDto;

  @ApiPropertyOptional({ format: 'uuid', description: 'Gmail: the connected account it watches.' })
  connectionId?: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Gmail: the query a new message must match; null for every new message.',
  })
  query?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: GmailTrackResponseDto,
    description: 'Gmail: the items it follows by state; null wakes on each new mail.',
  })
  track?: GmailTrackResponseDto | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Slack: the channel ids it watches, in its bot’s Slack app.',
  })
  channels?: string[];

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'Slack: the one person (a Slack user id) whose messages fire it; null for anyone’s.',
  })
  author?: string | null;

  @ApiPropertyOptional({ description: 'Slack: whether a reply in a thread fires it too.' })
  threadReplies?: boolean;

  @ApiPropertyOptional({ nullable: true, type: Date, description: 'Schedule: the next slot, UTC.' })
  nextFireAt!: Date | null;
}

export class AutomationRunSummaryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    description: 'The name the agent gave the session, or the automation’s name and cause.',
  })
  title!: string;

  @ApiProperty({ enum: AUTOMATION_RUN_STATUSES })
  status!: AutomationRunStatus;

  @ApiProperty({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'The session the run started — the run view — or null while queued or skipped.',
  })
  sessionId!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class AutomationResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Whose runs these are: every run acts as this person.',
  })
  ownerUserId!: string;

  @ApiProperty({ description: 'Whether the caller owns it.' })
  ownedByMe!: boolean;

  @ApiProperty({ example: 'Review new pull requests' })
  name!: string;

  @ApiProperty({
    enum: AUTOMATION_STATUSES,
    description: '`running` while any run is live, else `active` or `paused`.',
  })
  status!: AutomationStatus;

  @ApiPropertyOptional({ nullable: true, type: Date })
  pausedAt!: Date | null;

  @ApiPropertyOptional(nullableEnum(AUTOMATION_PAUSED_REASONS))
  pausedReason!: AutomationPausedReason | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Date,
    description: 'The earliest next slot of its schedule triggers. Null when paused or event-only.',
  })
  nextRunAt!: Date | null;

  @ApiProperty({ type: AutomationRevisionResponseDto })
  revision!: AutomationRevisionResponseDto;

  @ApiProperty({ type: [AutomationTriggerResponseDto] })
  triggers!: AutomationTriggerResponseDto[];

  @ApiPropertyOptional(nullableEnum(['skip', 'queue']))
  overlap!: 'skip' | 'queue' | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  maxRunsPerHour!: number | null;

  @ApiProperty({
    description: 'Send it back on a save; a stale one is refused (`AUTOMATIONS_003`).',
  })
  version!: number;

  @ApiProperty({ description: 'Runs that became sessions, over the listed window.' })
  runCount!: number;

  @ApiProperty({
    type: [AutomationRunSummaryResponseDto],
    description: 'The last six, newest first.',
  })
  lastRuns!: AutomationRunSummaryResponseDto[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
