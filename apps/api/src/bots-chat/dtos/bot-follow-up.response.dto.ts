import { ApiProperty } from '@nestjs/swagger';
import {
  BOT_CHECK_BACK_ABOUT_MAX,
  BOT_FOLLOW_UP_CONDITION_MAX,
  BOT_FOLLOW_UP_EVIDENCE_MAX,
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_OUTCOMES,
  BOT_FOLLOW_UP_STATE_MAX,
  BOT_FOLLOW_UP_STATUSES,
  type BotFollowUpNotify,
  type BotFollowUpOutcome,
  type BotFollowUpStatus,
} from '@oppenheimer/shared';

/** A follow-up a bot promised with `check_back`, and where its checks stand. */
export class BotFollowUpResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    description: 'What the bot looks at, in its words.',
    maxLength: BOT_CHECK_BACK_ABOUT_MAX,
  })
  target!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'What counts as done; null when the bot named none.',
    maxLength: BOT_FOLLOW_UP_CONDITION_MAX,
  })
  condition!: string | null;

  @ApiProperty({
    enum: BOT_FOLLOW_UP_NOTIFY,
    description:
      'When the person hears: at every verified change and the end, at the end only, or only on success.',
  })
  notify!: BotFollowUpNotify;

  @ApiProperty({ enum: BOT_FOLLOW_UP_STATUSES })
  status!: BotFollowUpStatus;

  @ApiProperty({ description: 'How many timed checks ran.' })
  looks!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the next check, or the expiry, is due; null once it ended.',
  })
  nextCheckAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  deadlineAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastCheckedAt!: string | null;

  @ApiProperty({
    enum: BOT_FOLLOW_UP_OUTCOMES,
    nullable: true,
    description: 'What the newest check found; `unverified` when it could not read the source.',
  })
  lastOutcome!: BotFollowUpOutcome | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The newest state a check verified; a check that could not verify leaves it. Null while none could.',
    maxLength: BOT_FOLLOW_UP_STATE_MAX,
  })
  lastVerifiedState!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastVerifiedAt!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'What the check that found it done saw.',
    maxLength: BOT_FOLLOW_UP_EVIDENCE_MAX,
  })
  evidence!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endedAt!: string | null;
}

/** A bot's follow-ups, the active ones first, then the newest that ended. */
export class BotFollowUpListResponseDto {
  @ApiProperty({ type: [BotFollowUpResponseDto] })
  items!: BotFollowUpResponseDto[];
}
