import { Inject, Injectable } from '@nestjs/common';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import type { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';
import { viewableImage } from '../../domain/messages/bot-image-view.policy';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';

/** The conversation an image is looked up in: a bot's chat, or one of its contacts'. */
export interface BotChatImageWhere {
  organizationId: OrganizationId;
  botId: BotId;
  conversationId: string;
}

/** An image of the chat by id: found and of a type and size a model takes, or why not. */
export type BotChatImageFound =
  | { kind: 'found'; image: BotAttachmentEntity }
  | { kind: 'missing' }
  | { kind: 'unreadable'; image: BotAttachmentEntity };

/** A found image's bytes, or why there are none to send. */
export type BotChatImageRead =
  | { kind: 'read'; data: Buffer }
  | { kind: 'gone' }
  | { kind: 'unreadable' };

/**
 * An earlier image of a chat, as a turn may reach it again (`view_image`, an
 * image sent on to another bot): only one a message of that conversation
 * carries, of that bot and workspace, matched by id, so an id from another
 * conversation, another bot or an unsent upload is missing; and only while
 * it is an image type a model reads within the limit, checked on the row and
 * again on the bytes read. Finding and reading are apart so a caller can
 * spend a budget on an image that is there before reading it. What a refusal
 * says is the caller's.
 */
@Injectable()
export class BotChatImageResolver {
  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly images: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
  ) {}

  async find(where: BotChatImageWhere, id: string): Promise<BotChatImageFound> {
    const found = await this.images.findInConversation(
      where.organizationId,
      where.botId,
      where.conversationId,
      id,
    );
    if (found.isNone()) return { kind: 'missing' };
    const image = found.unwrap();
    return viewableImage(image) ? { kind: 'found', image } : { kind: 'unreadable', image };
  }

  async read(image: BotAttachmentEntity): Promise<BotChatImageRead> {
    const data = await this.files.read(image.storageKey).catch(() => null);
    if (!data) return { kind: 'gone' };
    if (!viewableImage({ mimeType: image.mimeType, sizeBytes: data.length })) {
      return { kind: 'unreadable' };
    }
    return { kind: 'read', data };
  }
}
