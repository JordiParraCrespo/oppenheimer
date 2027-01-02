import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import {
  MAIL_PLAN_KINDS,
  MAIL_SUBJECT_MAX,
  type MailPlan,
  type MailPlanKind,
} from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MAIL_SEND_STATUSES, type MailSendStatus } from '../domain/mail-send.entity';

/**
 * One message a bot sent from a person's Gmail: claimed before Gmail is asked,
 * keyed by the approval it carries out, so a retried job never sends twice; and
 * the record of what went out. The body is never kept.
 */
@Entity('mail_send')
@Index('UQ_mail_send_approval', ['approvalId'], { unique: true })
@Index('IDX_mail_send_connection_created', ['connectionId', 'createdAt'])
@Index('IDX_mail_send_user_updated', ['organizationId', 'userId', 'updatedAt'])
@Index('IDX_mail_send_due', ['scheduledFor'], { where: `"status" = 'scheduled'` })
@Check('CHK_mail_send_status', `"status" IN (${sqlList(MAIL_SEND_STATUSES)})`)
@Check(
  'CHK_mail_send_scheduled',
  `"status" <> 'scheduled' OR ("scheduledFor" IS NOT NULL AND "plan" IS NOT NULL)`,
)
@Check('CHK_mail_send_kind', `"kind" IN (${sqlList(MAIL_PLAN_KINDS)})`)
export class MailSendOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'uuid', nullable: true })
  connectionId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  botId!: BotId | null;

  @Column({ type: 'uuid' })
  approvalId!: string;

  @Column({ type: 'varchar', length: 16 })
  kind!: MailPlanKind;

  @Column({ type: 'varchar', length: 320 })
  accountEmail!: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  recipients!: string[];

  @Column({ type: 'varchar', length: MAIL_SUBJECT_MAX })
  subject!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: MailSendStatus;

  @Column({ type: 'varchar', length: 64, nullable: true })
  gmailMessageId!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  gmailThreadId!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  sentAt!: Date | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  scheduledFor!: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  plan!: MailPlan | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
