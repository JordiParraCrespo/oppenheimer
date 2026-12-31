import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';

/** The images of a bot, from any of its chats, for a tool that sends them on. */
export interface BotOwnImagesPort {
  /** Those among `ids`, in no order; an id that names none of this bot's is left out. */
  findMany(
    organizationId: OrganizationId,
    botId: BotId,
    ids: readonly string[],
  ): Promise<BotAttachmentEntity[]>;
  /** An image's bytes, or null when storage no longer gives them. */
  read(image: BotAttachmentEntity): Promise<Buffer | null>;
}
