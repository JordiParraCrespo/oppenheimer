import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  BOT_FOLLOW_UP_CONDITION_MAX,
  BOT_FOLLOW_UP_EVIDENCE_MAX,
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_OUTCOMES,
  BOT_FOLLOW_UP_STATE_MAX,
  BOT_FOLLOW_UP_STATUSES,
  type BotId,
  type OrganizationId,
  TIME_ZONE_MAX,
} from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

/** A follow-up a bot promised with `check_back` (`1795941112389-AddBotFollowUps`). */
@Entity('bot_follow_up')
@Index('UQ_bot_follow_up_active_condition', ['organizationId', 'botId', 'conditionKey'], {
  unique: true,
  where: `status = 'active'`,
})
@Index('IDX_bot_follow_up_bot', ['organizationId', 'botId', 'createdAt'])
@Index('IDX_bot_follow_up_origin_turn', ['organizationId', 'originTurnId'])
@Check(
  'CHK_bot_follow_up_status',
  `status IN (${sqlList(BOT_FOLLOW_UP_STATUSES)}) AND (status = 'active') = ("endedAt" IS NULL) AND (status = 'active' OR "nextCheckAt" IS NULL)`,
)
@Check('CHK_bot_follow_up_notify', `notify IN (${sqlList(BOT_FOLLOW_UP_NOTIFY)})`)
@Check(
  'CHK_bot_follow_up_outcome',
  `"lastOutcome" IS NULL OR "lastOutcome" IN (${sqlList(BOT_FOLLOW_UP_OUTCOMES)})`,
)
@Check('CHK_bot_follow_up_target', `char_length(target) > 0`)
@Check('CHK_bot_follow_up_condition', `condition IS NULL OR char_length(condition) > 0`)
@Check('CHK_bot_follow_up_looks', `looks >= 0`)
@Check('CHK_bot_follow_up_verified', `num_nonnulls("lastVerifiedState", "lastVerifiedAt") <> 1`)
@Check(
  'CHK_bot_follow_up_deadline',
  `isfinite("deadlineAt") AND "deadlineAt" - "createdAt" <= interval '24 hours 1 minute'`,
)
@Check(
  'CHK_bot_follow_up_credential_scopes',
  `"credentialScopes" IS NULL OR jsonb_typeof("credentialScopes") = 'array'`,
)
export class BotFollowUpOrmEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_bot_follow_up' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'uuid' })
  originTurnId!: string;

  /** Where the promise was made: the bot's id for its console chat. */
  @Column({ type: 'uuid' })
  conversationId!: string;

  @Column({ type: 'varchar', length: 300 })
  target!: string;

  @Column({ type: 'varchar', length: BOT_FOLLOW_UP_CONDITION_MAX, nullable: true })
  condition!: string | null;

  /** SHA-256 hex of the folded target and condition (`followUpConditionKey`). */
  @Column({ type: 'char', length: 64 })
  conditionKey!: string;

  @Column({ type: 'varchar', length: 16 })
  notify!: string;

  @Column({ type: 'varchar', length: 16, default: 'active' })
  status!: string;

  @Column({ type: 'integer', default: 0 })
  looks!: number;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  nextCheckAt!: Date | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  deadlineAt!: Date;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastCheckedAt!: Date | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  lastOutcome!: string | null;

  @Column({ type: 'varchar', length: BOT_FOLLOW_UP_STATE_MAX, nullable: true })
  lastVerifiedState!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastVerifiedAt!: Date | null;

  @Column({ type: 'varchar', length: BOT_FOLLOW_UP_EVIDENCE_MAX, nullable: true })
  evidence!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  credentialScopes!: string[] | null;

  @Column({ type: 'varchar', length: TIME_ZONE_MAX, nullable: true })
  timeZone!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  endedAt!: Date | null;

  @VersionColumn({ default: 1 })
  version!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
