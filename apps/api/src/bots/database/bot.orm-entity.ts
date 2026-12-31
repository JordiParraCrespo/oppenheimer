import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import {
  BOT_AVATAR_COLORS,
  BOT_DESCRIPTION_MAX,
  BOT_NAME_MAX,
  BOT_PERMISSIONS,
  BOT_PROVIDERS,
  BOT_RUNTIMES,
  BOT_URGENT_CHANNELS,
  type BotId,
  IDEMPOTENCY_KEY_MAX,
  MODEL_ID_MAX,
} from '@oppenheimer/shared';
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

/**
 * A bot (`1791001500000-AddBots`). `UQ_bot_organization_id` is the target of
 * its documents' and memory's composite keys, which keep them in the bot's
 * workspace.
 */
@Entity('bot')
@Unique('UQ_bot_organization_id', ['organizationId', 'id'])
@Index('IDX_bot_group_position', ['organizationId', 'groupId', 'position'])
@Index('IDX_bot_created_by', ['createdByUserId'], { where: '"createdByUserId" IS NOT NULL' })
@Index('IDX_bot_home_host', ['homeHostId'], { where: '"homeHostId" IS NOT NULL' })
@Index('IDX_bot_created_by_bot', ['organizationId', 'createdByBotId'], {
  where: '"createdByBotId" IS NOT NULL',
})
@Index('UQ_bot_organization_idempotency', ['organizationId', 'idempotencyKey'], {
  unique: true,
  where: '"idempotencyKey" IS NOT NULL',
})
@Check('CHK_bot_name', `char_length(btrim("name")) > 0`)
@Check('CHK_bot_avatar_color', `"avatarColor" IN (${sqlList(BOT_AVATAR_COLORS)})`)
@Check(
  'CHK_bot_avatar_face',
  `"avatarFace" IS NULL OR ("avatarFace" ->> 'hat' IN ('fedora', 'porkpie', 'bowler', 'tophat', 'cap', 'beanie') AND "avatarFace" ->> 'eyes' IN ('dots', 'happy', 'wink', 'big') AND "avatarFace" ->> 'mouth' IN ('smile', 'grin', 'o')) IS TRUE`,
)
@Check('CHK_bot_position', `"position" >= 0`)
@Check('CHK_bot_permission', `"permission" IN (${sqlList(BOT_PERMISSIONS)})`)
@Check('CHK_bot_runtime', `"runtime" IN (${sqlList(BOT_RUNTIMES)})`)
@Check(
  'CHK_bot_urgent_notices_to',
  `"urgentNoticesTo" IS NULL OR "urgentNoticesTo" IN (${sqlList(BOT_URGENT_CHANNELS)})`,
)
@Check('CHK_bot_provider', `"provider" IN (${sqlList(BOT_PROVIDERS)})`)
@Check(
  'CHK_bot_sections',
  `"sections" <@ ARRAY['sessions', 'automations', 'plan']::character varying(16)[]`,
)
export class BotOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: BotId;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid', nullable: true })
  createdByUserId!: UserId | null;

  /** The bot that made it through `create_bot` (`1791002400000-AddBotCreatedByBot`). */
  @Column({ type: 'uuid', nullable: true })
  createdByBotId!: BotId | null;

  /** The creating tool call's key, so a retried call finds the bot instead of making another. */
  @Column({ type: 'varchar', length: IDEMPOTENCY_KEY_MAX, nullable: true })
  idempotencyKey!: string | null;

  @Column({ type: 'varchar', length: BOT_NAME_MAX })
  name!: string;

  @Column({ type: 'varchar', length: BOT_DESCRIPTION_MAX, default: '' })
  description!: string;

  @Column({ type: 'varchar', length: 16, default: 'mint' })
  avatarColor!: string;

  /** The drawn face picked before bots were characters; the console no longer shows it (`1794077408785-AddBotAvatarFace`). */
  @Column({ type: 'jsonb', nullable: true })
  avatarFace!: { hat: string; eyes: string; mouth: string } | null;

  @Column({ type: 'uuid', nullable: true })
  groupId!: string | null;

  @Column({ type: 'integer', default: 0 })
  position!: number;

  @Column({ type: 'uuid', nullable: true })
  homeHostId!: HostId | null;

  @Column({ type: 'varchar', length: 16, default: 'anthropic' })
  provider!: string;

  @Column({ type: 'varchar', length: MODEL_ID_MAX, nullable: true })
  model!: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  effort!: string | null;

  @Column({ type: 'varchar', length: 8, default: 'auto' })
  permission!: string;

  @Column({ type: 'boolean', default: true })
  learnAutomatically!: boolean;

  /**
   * When the skill curator's day was last claimed (`stageCuration`); null
   * before the first. Written by that one statement, never by the mapper.
   */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  skillsCuratedAt!: Date | null;

  /** Where its owner turns run (`AddBotRuntime`): `oppenheimer` or `host`. */
  @Column({ type: 'varchar', length: 16, default: 'oppenheimer' })
  runtime!: string;

  /** Where its urgent notices also go (`1795950000001-AddBotUrgentNotices`); null for the Inbox alone. */
  @Column({ type: 'varchar', length: 8, nullable: true })
  urgentNoticesTo!: string | null;

  /** The console sections whose sidebar lists it (`1791003500000-AddBotSections`). */
  @Column({ type: 'varchar', length: 16, array: true, default: () => "'{}'" })
  sections!: string[];

  /** When its chat last had a message; null until the first. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastMessageAt!: Date | null;

  /** The start of that message, for the sidebar's line. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  lastMessagePreview!: string | null;

  /** When the bot last wrote words in a chat; written with the message, never an edit. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastReplyAt!: Date | null;

  /** When the person last read its chat; null before they first did. Written only by acknowledging. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  acknowledgedAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
