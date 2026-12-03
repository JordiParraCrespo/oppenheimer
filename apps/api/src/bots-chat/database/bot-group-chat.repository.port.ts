import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotGroupChatEntity } from '../domain/bot-group-chat.entity';
import type { BotGroupChatLine } from '../domain/bot-group-chat.policy';

/** A member's turns in a room: when the last was queued, and whether one is queued or running. */
export interface BotGroupChatTurns {
  botId: string;
  lastTurnAt: Date;
  working: boolean;
}

/**
 * Group chats: the rooms with their members, their lines, and each member's
 * conversation in a room, where its turns there run.
 */
export interface BotGroupChatRepositoryPort {
  /** The workspace's rooms, the one with the latest line first; at most `limit`. */
  findAll(scope: AccessScope, limit: number): Promise<BotGroupChatEntity[]>;
  findOne(scope: AccessScope, id: string): Promise<BotGroupChatEntity | null>;
  /** A worker's read, by the ids its job carries. */
  findForRun(organizationId: string, id: string): Promise<BotGroupChatEntity | null>;
  /** The room a member's conversation is in; null for any other conversation. */
  findByConversation(
    organizationId: string,
    conversationId: string,
  ): Promise<BotGroupChatEntity | null>;
  /** The room and its members, in one transaction. */
  insert(chat: BotGroupChatEntity): Promise<void>;
  /**
   * Its name and its members, in one transaction: a bot no longer in it
   * leaves, with its conversation in the room. `missing` when it is gone.
   */
  save(chat: BotGroupChatEntity): Promise<'saved' | 'missing'>;
  /** The room, its lines and every member's conversation in it, their turns with them. */
  delete(chat: BotGroupChatEntity): Promise<void>;
  /**
   * The line, and the room's latest-line time, in one transaction. False,
   * and nothing written, when the room is gone.
   */
  insertLine(line: BotGroupChatLine): Promise<boolean>;
  /** A page of lines, newest first, before the line `before` (or the newest); at most `limit`. */
  findLines(
    organizationId: string,
    groupChatId: string,
    before: string | null,
    limit: number,
  ): Promise<BotGroupChatLine[]>;
  /** The room's newest `limit` lines, oldest first. */
  findRecentLines(
    organizationId: string,
    groupChatId: string,
    limit: number,
  ): Promise<BotGroupChatLine[]>;
  /** Each member's turns in the room, for the members that had any. */
  findTurns(organizationId: string, groupChatId: string): Promise<BotGroupChatTurns[]>;
  /** The member's conversation in the room, made now when it has none. */
  conversationFor(organizationId: string, groupChatId: string, botId: string): Promise<string>;
}
