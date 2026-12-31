import type { OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import type { WhatsappRouteChanges } from '../domain/whatsapp-chat-route.policy';

/** A number's place: every read of its grants is by the number, found as its owner first. */
export interface WhatsappGrantsOf {
  organizationId: OrganizationId;
  accountId: string;
}

/** What an allowed chat may change: which bot answers, its name as last seen, and its stop. */
export type WhatsappGrantColumn = 'botId' | 'chatName' | 'stoppedAt';

/**
 * The chats a number allows. Reads and writes are by the number, which the
 * caller has already found as its owner (`WhatsappChatResolver.account`), so
 * nobody reaches another person's grants through an id.
 */
export interface WhatsappChatGrantRepositoryPort {
  /** The number's allowed chats, the oldest first. */
  findAll(of: WhatsappGrantsOf): Promise<WhatsappChatGrantEntity[]>;
  findById(of: WhatsappGrantsOf, id: string): Promise<Option<WhatsappChatGrantEntity>>;
  findByChat(of: WhatsappGrantsOf, chatId: string): Promise<Option<WhatsappChatGrantEntity>>;
  /**
   * A new grant, while the number allows fewer than `limit` chats; a chat
   * already allowed answers `taken` (`UQ_whatsapp_chat_grant_chat`). This and
   * `route` add to a number's grants one at a time, so together they never pass it.
   */
  insert(grant: WhatsappChatGrantEntity, limit: number): Promise<CappedInsertOutcome>;
  /**
   * Writes the columns the caller changed, and no other: who answers (Settings)
   * and the stop (the person, in the chat) change at once, and a copy loaded
   * before the other changed would put it back.
   */
  save(
    grant: WhatsappChatGrantEntity,
    changed: readonly [WhatsappGrantColumn, ...WhatsappGrantColumn[]],
  ): Promise<void>;
  delete(grant: WhatsappChatGrantEntity): Promise<void>;
  /**
   * One change of who answers a set of the number's chats, all of it or none;
   * of a chat already allowed, only its bot is written.
   * A chat allowed meanwhile keeps the grant it was given (its id, who allowed
   * it, its name, its stop) and takes this change's bot; so a retry of a change
   * already made changes nothing. A change that allows new chats and would
   * leave the number allowing more than `limit` writes nothing.
   */
  route(
    of: WhatsappGrantsOf,
    changes: WhatsappRouteChanges,
    limit: number,
  ): Promise<'routed' | 'limit_reached'>;
}
