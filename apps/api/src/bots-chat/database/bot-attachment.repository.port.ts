import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotAttachmentEntity } from '../domain/messages/bot-attachment.entity';

export interface BotAttachmentRepositoryPort {
  insert(attachment: BotAttachmentEntity): Promise<void>;
  /** One image of a bot, sent or not. */
  findForBot(
    organizationId: OrganizationId,
    botId: BotId,
    id: string,
  ): Promise<Option<BotAttachmentEntity>>;
  /** The images of a bot among `ids`, in no order; an id that names none is left out. */
  findManyForBot(
    organizationId: OrganizationId,
    botId: BotId,
    ids: readonly string[],
  ): Promise<BotAttachmentEntity[]>;
  /**
   * One image of a bot carried by a message of `conversationId`: what
   * `view_image` may load again. An unsent upload, or an image of another
   * conversation of the bot (a contact's), is none.
   */
  findInConversation(
    organizationId: OrganizationId,
    botId: BotId,
    conversationId: string,
    id: string,
  ): Promise<Option<BotAttachmentEntity>>;
  /** The images a message carries, in no order. */
  findForMessage(organizationId: OrganizationId, messageId: string): Promise<BotAttachmentEntity[]>;
  /**
   * The oldest `limit` images no message carries that were uploaded before
   * `cutoff`: never sent, or their message is gone. Every workspace's, in
   * `(createdAt, id)` order, after `after` when given; `next` is where the
   * page after this one starts, null when this is the last.
   */
  findUnclaimedBefore(
    cutoff: Date,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<BotAttachmentEntity>>;
  /** Deletes the rows of `ids` that are still unclaimed; how many it deleted. */
  deleteUnclaimed(ids: readonly string[]): Promise<number>;
}
