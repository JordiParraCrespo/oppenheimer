import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import {
  WHATSAPP_ACCOUNT_STATUSES,
  WHATSAPP_LABEL_MAX,
  WHATSAPP_OWNER_CODE_ATTEMPTS_MAX,
  type WhatsappAccountStatus,
} from '@oppenheimer/shared';
import { WHATSAPP_QR_MAX_CHARS } from '@oppenheimer/shared/protocol';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A number a person linked as a WhatsApp device on one of their hosts. One per
 * host, since a runner holds one device; the device's keys stay on the host and
 * are never here.
 */
@Entity('whatsapp_account')
@Index('UQ_whatsapp_account_host', ['hostId'], { unique: true })
@Index('UQ_whatsapp_account_organization_id', ['organizationId', 'id'], { unique: true })
@Index('IDX_whatsapp_account_owner', ['organizationId', 'userId'])
@Index('IDX_whatsapp_account_user', ['userId'])
@Index('IDX_whatsapp_account_answering_bot', ['organizationId', 'answeringBotId'], {
  where: '"answeringBotId" IS NOT NULL',
})
@Check(
  'CHK_whatsapp_account_owner_code',
  `num_nonnulls("ownerPendingPhone", "ownerCodeHash", "ownerCodeExpiresAt") IN (0, 3)`,
)
@Check(
  'CHK_whatsapp_account_owner_code_attempts',
  `"ownerCodeAttempts" BETWEEN 0 AND ${WHATSAPP_OWNER_CODE_ATTEMPTS_MAX}`,
)
@Check('CHK_whatsapp_account_status', `"status" IN (${sqlList(WHATSAPP_ACCOUNT_STATUSES)})`)
export class WhatsappAccountOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'uuid' })
  hostId!: HostId;

  @Column({ type: 'varchar', length: WHATSAPP_LABEL_MAX })
  label!: string;

  @Column({ type: 'varchar', length: 16, default: 'pairing' })
  status!: WhatsappAccountStatus;

  @Column({ type: 'varchar', length: 128, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  displayName!: string | null;

  @Column({ type: 'varchar', length: WHATSAPP_QR_MAX_CHARS, nullable: true })
  qr!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  qrExpiresAt!: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  statusReason!: string | null;

  /** When the paired number was lost; null while it is linked (`AddWhatsappDisconnectedAt`). */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  disconnectedAt!: Date | null;

  /**
   * The Oppenheimer bot that answers the owner here by default
   * (`1794256897181-AnswerOnWhatsapp`); null while none does. A bot that is
   * one is not deleted (`NO ACTION`).
   */
  @Column({ type: 'uuid', nullable: true })
  answeringBotId!: BotId | null;

  /** The owner's own number, as its JID, once the code sent to it was entered. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  ownerPhone!: string | null;

  /** The number a code was sent to, waiting for it to be entered. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  ownerPendingPhone!: string | null;

  /** The waiting code's SHA-256, hex; never the code. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  ownerCodeHash!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  ownerCodeExpiresAt!: Date | null;

  /** Wrong codes entered for the waiting one; five lock it. */
  @Column({ type: 'smallint', default: 0 })
  ownerCodeAttempts!: number;

  /** When the owner was last confirmed, by code or by "It's me" (`1795950000002-HoldMovedWhatsappOwner`). */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  ownerConfirmedAt!: Date | null;

  /** When the owner's number moved to another phone after that; their messages are held. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  ownerMovedAt!: Date | null;

  /** When the held owner was last told so in their chat. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  ownerMovedToldAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
