import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  BOT_ATTACHMENT_NAME_MAX,
  BOT_IMAGE_MAX_BYTES,
  BOT_IMAGE_MIME_TYPES,
  type BotId,
  type OrganizationId,
  type UserId,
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

/** An image uploaded to a bot's chat (`1791003200000-AddBotAttachments`). */
@Entity('bot_attachment')
@Index('IDX_bot_attachment_message', ['messageId'])
@Index('IDX_bot_attachment_uploaded_by', ['uploadedByUserId'])
@Index('IDX_bot_attachment_unclaimed', ['createdAt', 'id'], { where: '"messageId" IS NULL' })
@Check('CHK_bot_attachment_mime_type', `"mimeType" IN (${sqlList(BOT_IMAGE_MIME_TYPES)})`)
@Check('CHK_bot_attachment_size', `"sizeBytes" > 0 AND "sizeBytes" <= ${BOT_IMAGE_MAX_BYTES}`)
export class BotAttachmentOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  /** Who may send it; null once that account is deleted. */
  @Column({ type: 'uuid', nullable: true })
  uploadedByUserId!: UserId | null;

  /** The message that carries it; null until it is sent, and again once that message is gone. */
  @Column({ type: 'uuid', nullable: true })
  messageId!: string | null;

  @Column({ type: 'varchar', length: 255 })
  storageKey!: string;

  @Column({ type: 'varchar', length: 16 })
  mimeType!: string;

  @Column({ type: 'integer' })
  sizeBytes!: number;

  @Column({ type: 'varchar', length: BOT_ATTACHMENT_NAME_MAX, default: '' })
  name!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
