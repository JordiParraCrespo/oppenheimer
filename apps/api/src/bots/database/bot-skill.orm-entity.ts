import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import {
  BOT_AUTHORS,
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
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
 * One skill of a bot: its name (also its slash command), the description each
 * turn's prompt lists, and the body it reads when it uses it. Capped per bot by
 * the API, counted under a lock on the bot.
 */
@Entity('bot_skill')
@Index('UQ_bot_skill_name', ['organizationId', 'botId', 'name'], { unique: true })
@Check('CHK_bot_skill_name', `"name" ~ '^[a-z0-9][a-z0-9-]{0,31}$'`)
@Check('CHK_bot_skill_description', `char_length(btrim("description")) > 0`)
@Check(
  'CHK_bot_skill_body',
  `char_length(btrim("body")) > 0 AND char_length("body") <= ${BOT_SKILL_BODY_MAX}`,
)
@Check('CHK_bot_skill_source', `"source" IN (${sqlList(BOT_AUTHORS)})`)
@Check('CHK_bot_skill_revision', `"revision" >= 1`)
@Check('CHK_bot_skill_pinned_not_archived', `NOT ("pinned" AND "archivedAt" IS NOT NULL)`)
export class BotSkillOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'varchar', length: BOT_SKILL_NAME_MAX })
  name!: string;

  @Column({ type: 'varchar', length: BOT_SKILL_DESCRIPTION_MAX })
  description!: string;

  @Column({ type: 'text' })
  body!: string;

  /** The person may run it as `/<name>`. */
  @Column({ type: 'boolean', default: true })
  userInvocable!: boolean;

  /** The prompt lists it, so the bot may use it unasked. */
  @Column({ type: 'boolean', default: true })
  modelInvocable!: boolean;

  @Column({ type: 'varchar', length: 8, default: 'user' })
  source!: string;

  /** The person keeps it out of the curator: never merged away, never archived. */
  @Column({ type: 'boolean', default: false })
  pinned!: boolean;

  /** When it was put away: not listed to the model, not runnable; null while in use. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  archivedAt!: Date | null;

  /** When `use_skill` read it or a slash command ran it; null for never since the column came. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  lastUsedAt!: Date | null;

  /** Goes up by one with each change of its name, description or body. */
  @Column({ type: 'integer', default: 1 })
  revision!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
