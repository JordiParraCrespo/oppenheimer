import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { Check, Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * One ended turn of a bot, kept past a cleared chat: its time, for a median,
 * and a routine run's outcome by `automationRunId`. Keyed by the turn's id
 * with no foreign key to it. Append-only. See `1796627850050-AddBotLedger`.
 */
@Entity('bot_turn_time')
@Index('IDX_bot_turn_time_bot', ['organizationId', 'botId', 'endedAt'])
@Index('IDX_bot_turn_time_ended', ['organizationId', 'endedAt'])
@Index('IDX_bot_turn_time_automation_run', ['organizationId', 'automationRunId', 'endedAt'], {
  where: '"automationRunId" IS NOT NULL',
})
@Check(
  'CHK_bot_turn_time_origin',
  `"origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back')`,
)
@Check('CHK_bot_turn_time_status', `"status" IN ('completed', 'cancelled', 'failed')`)
@Check(
  'CHK_bot_turn_time_failure',
  `("status" = 'failed') = ("failure" <> '') AND ("failure" = '' OR "failure" IN ('rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'adrift', 'interrupted', 'storage', 'other'))`,
)
@Check(
  'CHK_bot_turn_time_active',
  `"activeMs" >= 0 AND ("startedAt" IS NOT NULL OR "activeMs" = 0)`,
)
export class BotTurnTimeOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_turn_time' })
  turnId!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  botId!: string;

  /** The routine run that queued the turn; null for a turn no automation ran. No FK: runs are purged first. */
  @Column({ type: 'uuid', nullable: true })
  automationRunId!: string | null;

  @Column({ type: 'varchar', length: 16 })
  origin!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: string;

  /** The turn's closed reason; empty unless it failed. */
  @Column({ type: 'varchar', length: 16, default: '' })
  failure!: string;

  /** Null for a turn that ended before it ran. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  startedAt!: Date | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  endedAt!: Date;

  @Column({ type: 'bigint', default: 0 })
  activeMs!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
