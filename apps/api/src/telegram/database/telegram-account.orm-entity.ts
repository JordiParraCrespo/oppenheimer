import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import {
  TELEGRAM_ACCOUNT_STATUSES,
  TELEGRAM_LABEL_MAX,
  type TelegramAccountStatus,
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

/**
 * A Telegram bot a person connected on one of their hosts. One per host, since
 * a runner polls one; the bot's token stays on the host and is never here.
 */
@Entity('telegram_account')
@Index('UQ_telegram_account_host', ['hostId'], { unique: true })
@Index('UQ_telegram_account_organization_id', ['organizationId', 'id'], { unique: true })
@Index('IDX_telegram_account_owner', ['organizationId', 'userId'])
@Index('IDX_telegram_account_user', ['userId'])
@Index('IDX_telegram_account_answering_bot', ['organizationId', 'answeringBotId'], {
  where: '"answeringBotId" IS NOT NULL',
})
@Check(
  'CHK_telegram_account_owner_link',
  `("ownerLinkCodeHash" IS NULL) = ("ownerLinkExpiresAt" IS NULL)`,
)
@Check('CHK_telegram_account_status', `"status" IN (${sqlList(TELEGRAM_ACCOUNT_STATUSES)})`)
export class TelegramAccountOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'uuid' })
  hostId!: HostId;

  @Column({ type: 'varchar', length: TELEGRAM_LABEL_MAX })
  label!: string;

  @Column({ type: 'varchar', length: 16, default: 'connecting' })
  status!: TelegramAccountStatus;

  // allow(raw-id): Telegram’s number for the account it runs as a bot.
  @Column({ type: 'varchar', length: 21, nullable: true })
  botId!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  username!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  displayName!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  statusReason!: string | null;

  /** The Oppenheimer bot that answers here (`1794241820830-AnswerOnTelegram`). */
  @Column({ type: 'uuid', nullable: true })
  answeringBotId!: BotId | null;

  @Column({ type: 'varchar', length: 21, nullable: true })
  ownerTelegramId!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ownerLinkCodeHash!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  ownerLinkExpiresAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
