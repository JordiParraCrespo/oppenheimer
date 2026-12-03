import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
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

/** What a conversation is: the console chat, a channel's chat with the bot, or its part in a group chat. */
export type BotConversationKind = 'console' | 'telegram' | 'whatsapp' | 'slack' | 'group';

/**
 * One of a bot's conversations (`1794241820830-AnswerOnTelegram`,
 * `1794256897181-AnswerOnWhatsapp`, `1795193700000-AddSlack`): its console
 * chat, whose id is the bot's own, or a channel's chat with the bot
 * (Telegram, WhatsApp) from one start to the next, or a Slack thread. A channel chat's account is null once it was disconnected;
 * its history stays the bot's. A group chat's (`1796307399798-AddBotGroupChats`)
 * is one per member, deleted with the room; its `"chatId"` is the room's id.
 */
@Entity('bot_conversation')
@Unique('UQ_bot_conversation_organization_id', ['organizationId', 'id'])
@Index('IDX_bot_conversation_bot', ['organizationId', 'botId'])
@Index(
  'UQ_bot_conversation_telegram_chat',
  ['telegramAccountId', 'chatId', 'botId', 'startsAtMessageId'],
  { unique: true, where: '"telegramAccountId" IS NOT NULL' },
)
@Index('IDX_bot_conversation_telegram_account', ['organizationId', 'telegramAccountId'], {
  where: '"telegramAccountId" IS NOT NULL',
})
@Index(
  'UQ_bot_conversation_whatsapp_chat',
  ['whatsappAccountId', 'chatId', 'botId', 'startsAtMessageId'],
  { unique: true, where: '"whatsappAccountId" IS NOT NULL' },
)
@Index('IDX_bot_conversation_whatsapp_account', ['organizationId', 'whatsappAccountId'], {
  where: '"whatsappAccountId" IS NOT NULL',
})
@Index(
  'UQ_bot_conversation_slack_chat',
  ['slackAccountId', 'chatId', 'botId', 'startsAtMessageId'],
  { unique: true, where: '"slackAccountId" IS NOT NULL' },
)
@Index('IDX_bot_conversation_slack_account', ['organizationId', 'slackAccountId'], {
  where: '"slackAccountId" IS NOT NULL',
})
@Index('UQ_bot_conversation_group_chat', ['organizationId', 'groupChatId', 'botId'], {
  unique: true,
  where: '"groupChatId" IS NOT NULL',
})
@Check('CHK_bot_conversation_kind', `kind IN ('console', 'telegram', 'whatsapp', 'slack', 'group')`)
@Check('CHK_bot_conversation_group', `(kind = 'group') = ("groupChatId" IS NOT NULL)`)
@Check('CHK_bot_conversation_console', `(kind = 'console') = (id = "botId")`)
@Check(
  'CHK_bot_conversation_channel',
  `(kind = 'console') = ("chatId" IS NULL) AND ("chatId" IS NULL) = ("startsAtMessageId" IS NULL)`,
)
@Check(
  'CHK_bot_conversation_account',
  `(kind = 'telegram' OR "telegramAccountId" IS NULL) AND (kind = 'whatsapp' OR "whatsappAccountId" IS NULL) AND (kind = 'slack' OR "slackAccountId" IS NULL)`,
)
export class BotConversationOrmEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_bot_conversation' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  botId!: string;

  @Column({ type: 'varchar', length: 16 })
  kind!: BotConversationKind;

  @Column({ type: 'uuid', nullable: true })
  telegramAccountId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  whatsappAccountId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  slackAccountId!: string | null;

  /** The group chat this conversation is the bot's part of; null on any other. */
  @Column({ type: 'uuid', nullable: true })
  groupChatId!: string | null;

  /** The chat's id on its channel: Telegram's number, WhatsApp's JID, or a Slack `<channel>:<thread ts>`. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  chatId!: string | null;

  /**
   * The message the conversation starts at, in the chat's order: Telegram's
   * message id, or the `whatsapp_message.seq`; 0 for a chat's first, and
   * for every Slack thread, which is one conversation from its start. It
   * holds the chat's messages up to the next conversation's start.
   */
  @Column({ type: 'bigint', nullable: true })
  startsAtMessageId!: string | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
