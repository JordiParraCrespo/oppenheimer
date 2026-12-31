import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { AutomationId, OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/** One firing of an automation. */
@Entity('automation_run')
@Check(
  'CHK_automation_run_webhook_payload',
  `"webhookPayload" IS NULL OR (jsonb_typeof("webhookPayload") = 'object' AND "inboundEventId" IS NULL)`,
)
@Unique('UQ_automation_run_automation_cause', ['automationId', 'causeKey'])
@Index('IDX_automation_run_organization_created', ['organizationId', 'createdAt', 'id'])
@Index('IDX_automation_run_automation_created', [
  'organizationId',
  'automationId',
  'createdAt',
  'id',
])
@Index('IDX_automation_run_revision', ['organizationId', 'revisionId'])
@Index('IDX_automation_run_trigger', ['triggerId'], { where: '"triggerId" IS NOT NULL' })
@Index('IDX_automation_run_inbound_event', ['inboundEventId'], {
  where: '"inboundEventId" IS NOT NULL',
})
@Index('UQ_automation_run_session', ['sessionId'], {
  unique: true,
  where: '"sessionId" IS NOT NULL',
})
@Index('IDX_automation_run_organization_session', ['organizationId', 'sessionId'], {
  where: '"sessionId" IS NOT NULL',
})
@Index('IDX_automation_run_bot_turn', ['organizationId', 'botTurnId'], {
  where: '"botTurnId" IS NOT NULL',
})
@Index('IDX_automation_run_requested_by', ['requestedByUserId'], {
  where: '"requestedByUserId" IS NOT NULL',
})
@Index('IDX_automation_run_pending', ['availableAt'], { where: `"outcome" = 'pending'` })
@Index('IDX_automation_run_dispatched', ['dispatchedAt'], { where: `"outcome" = 'dispatched'` })
@Index('IDX_automation_run_claimed', ['claimedAt'], {
  where: `"outcome" = 'pending' AND "claimedAt" IS NOT NULL`,
})
// BRIN on "createdAt" for the retention purge (`InitialSchema`).
@Index('IDX_automation_run_created_brin', { synchronize: false })
export class AutomationRunOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  automationId!: AutomationId;

  @Column({ type: 'uuid' })
  revisionId!: string;

  @Column({ type: 'uuid', nullable: true })
  triggerId!: string | null;

  @Column({ type: 'varchar', length: 16 })
  cause!: string;

  @Column({ type: 'varchar', length: 200 })
  causeKey!: string;

  @Column({ type: 'jsonb', default: {} })
  causeSummary!: Record<string, unknown>;

  @Column({ type: 'uuid', nullable: true })
  inboundEventId!: string | null;

  /** What was posted to a routine's webhook (`RunWebhookPayload`); never set with `inboundEventId`. */
  @Column({ type: 'jsonb', nullable: true })
  webhookPayload!: Record<string, unknown> | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  scheduledFor!: Date | null;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  outcome!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  skipReason!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  availableAt!: Date;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column({ type: 'uuid', nullable: true })
  sessionId!: SessionId | null;

  /** The bot turn a routine's run queued; never set with `sessionId`. */
  @Column({ type: 'uuid', nullable: true })
  botTurnId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  requestedByUserId!: UserId | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  dispatchedAt!: Date | null;

  /**
   * When this run reserved its slot, before it had a session to be counted by.
   * Still `pending` while it holds one — the reservation is not a state, so
   * "dispatched implies a session" keeps holding. Stale claims are ignored
   * rather than cleaned up; see the migration.
   */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  claimedAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
