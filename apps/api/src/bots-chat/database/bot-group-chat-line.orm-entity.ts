import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotGroupChatAuthor, BotGroupChatLineKind, Scope } from '@oppenheimer/shared';
import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** One line of a group chat, the owner's words or a bot's answer; append-only. */
@Entity('bot_group_chat_line')
@Index('IDX_bot_group_chat_line_room', ['organizationId', 'groupChatId', 'createdAt', 'id'])
@Index('IDX_bot_group_chat_line_author_bot', ['organizationId', 'authorBotId'], {
  where: '"authorBotId" IS NOT NULL',
})
@Index('IDX_bot_group_chat_line_author_user', ['authorUserId'], {
  where: '"authorUserId" IS NOT NULL',
})
@Check('CHK_bot_group_chat_line_author', `author IN ('owner', 'bot')`)
@Check('CHK_bot_group_chat_line_kind', `kind IN ('message', 'failure')`)
@Check(
  'CHK_bot_group_chat_line_owner',
  `author = 'bot' OR (kind = 'message' AND "authorBotId" IS NULL)`,
)
@Check('CHK_bot_group_chat_line_content', `char_length(content) > 0`)
export class BotGroupChatLineOrmEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_bot_group_chat_line' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  groupChatId!: string;

  @Column({ type: 'varchar', length: 8 })
  author!: BotGroupChatAuthor;

  @Column({ type: 'varchar', length: 16, default: 'message' })
  kind!: BotGroupChatLineKind;

  /** The bot that wrote it; null on the owner's, and once that bot is deleted. */
  @Column({ type: 'uuid', nullable: true })
  authorBotId!: string | null;

  /** The person who wrote it; null on a bot's, and once their account is gone. */
  @Column({ type: 'uuid', nullable: true })
  authorUserId!: string | null;

  @Column({ type: 'text' })
  content!: string;

  /** The members it named, by id, read whole. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  mentions!: string[];

  /** The bot's turn that wrote it; no foreign key, a correlation id. */
  @Column({ type: 'uuid', nullable: true })
  turnId!: string | null;

  /** What the credential that wrote the person's line may do; null for a browser session. */
  @Column({ type: 'jsonb', nullable: true })
  credentialScopes!: Scope[] | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
