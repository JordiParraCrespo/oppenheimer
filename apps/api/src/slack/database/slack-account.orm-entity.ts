import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { SLACK_ACCOUNT_STATUSES, type SlackAccountStatus } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  SLACK_BOT_NAME_MAX,
  SLACK_STATUS_REASON_MAX,
  SLACK_TEAM_NAME_MAX,
} from '../domain/slack-account.entity';

/**
 * A bot's own Slack app (`1795193700000-AddSlack`): one per bot, its bot token
 * and signing secret sealed under `SLACK_TOKEN_KEY`, and the one Slack user it
 * answers once a `link` code recorded them.
 */
@Entity('slack_account')
@Index('UQ_slack_account_organization_id', ['organizationId', 'id'], { unique: true })
@Index('UQ_slack_account_bot', ['botId', 'organizationId'], { unique: true })
@Index('UQ_slack_account_app', ['teamId', 'botUserId'], { unique: true })
@Index('IDX_slack_account_owner', ['organizationId', 'userId'])
@Index('IDX_slack_account_user', ['userId'])
@Check(
  'CHK_slack_account_owner_link',
  `("ownerLinkCodeHash" IS NULL) = ("ownerLinkExpiresAt" IS NULL)`,
)
@Check('CHK_slack_account_status', `"status" IN (${sqlList(SLACK_ACCOUNT_STATUSES)})`)
export class SlackAccountOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'varchar', length: 16, default: 'connected' })
  status!: SlackAccountStatus;

  @Column({ type: 'varchar', length: SLACK_STATUS_REASON_MAX, nullable: true })
  statusReason!: string | null;

  @Column({ type: 'varchar', length: 32 })
  teamId!: string;

  @Column({ type: 'varchar', length: SLACK_TEAM_NAME_MAX })
  teamName!: string;

  @Column({ type: 'varchar', length: 32 })
  botUserId!: string;

  @Column({ type: 'varchar', length: SLACK_BOT_NAME_MAX })
  botName!: string;

  @Column({ type: 'bytea' })
  sealedBotToken!: Buffer;

  @Column({ type: 'bytea' })
  sealedSigningSecret!: Buffer;

  @Column({ type: 'varchar', length: 8 })
  tokenHint!: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  ownerSlackUserId!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ownerLinkCodeHash!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  ownerLinkExpiresAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
