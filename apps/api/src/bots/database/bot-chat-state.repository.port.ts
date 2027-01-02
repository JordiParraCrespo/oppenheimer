import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import type { BotWordRole } from '../domain/bot-words.policy';

/** The bot whose row a write of the chat touches. */
export interface BotRef {
  organizationId: OrganizationId;
  botId: BotId;
}

/** Words said in a bot's chat: the person's, or the bot's own. */
export interface BotWords {
  role: BotWordRole;
  content: string;
}

/** What the messages left in a bot's chat say, as the chat reads them. */
export interface BotWordsLeft {
  /** The newest words, yours or the bot's; null when none are left. */
  last: { content: string; at: Date } | null;
  /** When the newest of the bot's own were said; null when none are left. */
  lastReplyAt: Date | null;
}

/**
 * What the chat keeps on the bot's own row: the last words of the sidebar's
 * line, when the bot last replied, and when its skills were last tidied. Each
 * write runs on the caller's transaction, so the row and the message it speaks
 * of commit together or not at all.
 */
export interface BotChatStateRepositoryPort {
  /** Words just said: the sidebar's line, and for the bot's own when it last replied. */
  recordWordsWithin(manager: EntityManager, bot: BotRef, words: BotWords): Promise<void>;
  /**
   * The line and the last reply as the messages left say, once some were
   * removed. The caller read them under its own lock on the bot's row, so words
   * said meanwhile are written after these, never under them.
   */
  replaceWordsWithin(manager: EntityManager, bot: BotRef, left: BotWordsLeft): Promise<void>;
  /** No last words: the chat was cleared. When the bot last replied stays. */
  clearWordsWithin(manager: EntityManager, bot: BotRef): Promise<void>;
  /** Whether the bot's skills were not tidied within `intervalMs`. An answer, not a claim. */
  isCurationDue(manager: EntityManager, bot: BotRef, intervalMs: number): Promise<boolean>;
  /** Claims the tidy unless one was claimed within `intervalMs`; of two claims at once, one wins. */
  claimCurationWithin(manager: EntityManager, bot: BotRef, intervalMs: number): Promise<boolean>;
}
