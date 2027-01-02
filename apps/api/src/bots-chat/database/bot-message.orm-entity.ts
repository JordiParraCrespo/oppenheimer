import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  BOT_MESSAGE_ROLES,
  BOT_REACTION_MAX,
  type BotId,
  type OrganizationId,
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
import { BOT_WORD_ROLES } from '../../bots/domain/bot-words.policy';

/** One thing a bot's chat draws (`1791001800000-AddBotTurns`). */
@Entity('bot_message')
@Index('IDX_bot_message_bot', ['organizationId', 'botId', 'createdAt', 'id'])
@Index('IDX_bot_message_conversation', ['organizationId', 'conversationId', 'createdAt', 'id'])
@Index('IDX_bot_message_turn', ['organizationId', 'turnId', 'position'])
// GIN over to_tsvector('simple', "content") for search_chat (`AddBotMessageSearch`).
@Index('IDX_bot_message_search', { synchronize: false })
@Check('CHK_bot_message_role', `"role" IN (${sqlList(BOT_MESSAGE_ROLES)})`)
@Check('CHK_bot_message_event', `("role" = 'event') = ("event" IS NOT NULL)`)
@Check('CHK_bot_message_position', `"position" >= 0`)
@Check('CHK_bot_message_turn', `"turnId" IS NOT NULL OR "role" = 'event'`)
@Check('CHK_bot_message_reaction', `"reaction" IS NULL OR "role" IN (${sqlList(BOT_WORD_ROLES)})`)
@Check('CHK_bot_message_bot_reaction', `"botReaction" IS NULL OR "role" = 'user'`)
export class BotMessageOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  /** Its conversation (`1794241820830-AnswerOnTelegram`): the bot's id for its console chat. */
  @Column({ type: 'uuid' })
  conversationId!: string;

  /** Null only for an event outside any turn (`1791003100000-AddRoutineActivityLines`). */
  @Column({ type: 'uuid', nullable: true })
  turnId!: string | null;

  @Column({ type: 'varchar', length: 16 })
  role!: string;

  @Column({ type: 'text', default: '' })
  content!: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  /** An activity line's calls (`BotToolStep`), read whole. */
  steps!: Record<string, unknown>[];

  @Column({ type: 'integer', default: 0 })
  position!: number;

  /** The images a message of yours carries (`BotAttachment`), read whole; empty on anything else. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  attachments!: Record<string, unknown>[];

  /** What an event says happened (`BotMessageEvent`), read whole; null on anything else. */
  @Column({ type: 'jsonb', nullable: true })
  event!: Record<string, unknown> | null;

  /** Media still to read when its turn starts (`BotPendingMedia`); null for none. */
  @Column({ type: 'jsonb', nullable: true })
  pendingMedia!: Record<string, unknown> | null;

  /** Your reaction, one emoji (`1795443646000-AddBotMessageReaction`); null for none. */
  @Column({ type: 'varchar', length: BOT_REACTION_MAX, nullable: true })
  reaction!: string | null;

  /** The bot's reaction to a message of yours (`1795446286144-AddBotMessageBotReaction`); null for none. */
  @Column({ type: 'varchar', length: BOT_REACTION_MAX, nullable: true })
  botReaction!: string | null;

  /**
   * When a steer was said (`1798721934891-AddBotMessageSaidAt`), its `createdAt` being where
   * the turn that took it placed it; null for a message never moved, said at its `createdAt`,
   * and for one moved before this column, whose time is not known.
   */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  saidAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
