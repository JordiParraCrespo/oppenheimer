import { Injectable } from '@nestjs/common';
import {
  BOT_PROVIDER_CATALOG,
  type BotAttachment,
  type BotId,
  type BotProvider,
  botTakesImages,
  type OrganizationId,
} from '@oppenheimer/shared';
import type { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { BotAttachmentStorePolicy } from '../messages/bot-attachment-store.policy';
import { BotChatImageResolver } from '../messages/bot-chat-image.resolver';

/** The images to send, or why the message is not sent, in words for the sending bot. */
export type BotPeerImagesResult = { images: BotAttachment[] } | { refusal: string };

/**
 * The images a bot sends another with `message_bot`/`ask_bot`: each one an
 * image a message of the sender's conversation carries, found and read as
 * `view_image` does (`BotChatImageResolver`), so a contact's turn reaches
 * only its own chat's images; copied as the receiving bot's own, stored by
 * no person, which the message claims as it is queued. A bot whose provider
 * reads no images (GLM, DeepSeek) is sent none: the message is refused, as your upload
 * to it is. A copy whose message is never queued (the chain refused it) is
 * no message's, and the daily sweep deletes it with its file.
 */
@Injectable()
export class BotPeerImagesResolver {
  constructor(
    private readonly attachmentStore: BotAttachmentStorePolicy,
    private readonly chatImages: BotChatImageResolver,
  ) {}

  async copy(
    from: { organizationId: OrganizationId; botId: BotId; conversationId: string },
    to: { id: BotId; name: string; provider: BotProvider },
    imageIds: readonly string[],
  ): Promise<BotPeerImagesResult> {
    const ids = [...new Set(imageIds)];
    if (ids.length === 0) return { images: [] };
    if (!botTakesImages(to.provider)) {
      return {
        refusal: promptText('bots/tools-peer-messages.refused-images-unread', {
          name: to.name,
          provider: BOT_PROVIDER_CATALOG[to.provider].label,
        }),
      };
    }
    const sources: { image: BotAttachmentEntity; data: Buffer }[] = [];
    for (const id of ids) {
      const found = await this.chatImages.find(from, id);
      if (found.kind === 'missing') {
        return { refusal: promptText('bots/tools-peer-messages.refused-image-not-found', { id }) };
      }
      const read = found.kind === 'found' ? await this.chatImages.read(found.image) : null;
      if (read?.kind !== 'read') {
        return {
          refusal: promptText('bots/tools-peer-messages.refused-image-unreadable', {
            name: found.image.name,
          }),
        };
      }
      sources.push({ image: found.image, data: read.data });
    }
    const images: BotAttachment[] = [];
    for (const { image, data } of sources) {
      images.push(await this.store(image, data, to.id));
    }
    return { images };
  }

  private async store(
    source: BotAttachmentEntity,
    data: Buffer,
    toBotId: BotId,
  ): Promise<BotAttachment> {
    const copy = await this.attachmentStore.store({
      organizationId: source.organizationId,
      botId: toBotId,
      uploadedByUserId: null,
      mimeType: source.mimeType,
      name: source.name,
      bytes: data,
      extension: source.storageKey.split('.').pop() ?? 'bin',
    });
    return copy.toMessageAttachment();
  }
}
