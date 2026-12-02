import { Inject, Injectable } from '@nestjs/common';
import {
  BOT_PROVIDER_CATALOG,
  type BotAttachment,
  type BotProvider,
  botTakesImages,
} from '@oppenheimer/shared';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../database/bot-attachment.repository.port';
import { BotAttachmentEntity } from '../domain/bot-attachment.entity';
import { viewableImage } from '../domain/bot-image-view.policy';
import { promptText } from '../domain/bot-prompt-text.policy';
import type { BotAttachmentFilesPort } from '../infrastructure/bot-attachment-files.port';

/** The images to send, or why the message is not sent, in words for the sending bot. */
export type BotPeerImagesResult = { images: BotAttachment[] } | { refusal: string };

/**
 * The images a bot sends another with `message_bot`/`ask_bot`: each one an
 * image a message of the sender's conversation carries (as `view_image`
 * finds it), so a contact's turn reaches only its own chat's images, copied
 * as the receiving bot's own, stored by no person, which the message claims
 * as it is queued. A bot whose provider reads no images (GLM) is sent
 * none: the message is refused, as your upload to it is. A copy whose message is never queued (the chain refused
 * it) is no message's, and the daily sweep deletes it with its file.
 */
@Injectable()
export class BotPeerImagesResolver {
  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
  ) {}

  async copy(
    from: { organizationId: string; botId: string; conversationId: string },
    to: { id: string; name: string; provider: BotProvider },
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
      const found = await this.attachments.findInConversation(
        from.organizationId,
        from.botId,
        from.conversationId,
        id,
      );
      if (found.isNone()) {
        return { refusal: promptText('bots/tools-peer-messages.refused-image-not-found', { id }) };
      }
      const image = found.unwrap();
      const data = viewableImage(image)
        ? await this.files.read(image.storageKey).catch(() => null)
        : null;
      if (!data || !viewableImage({ mimeType: image.mimeType, sizeBytes: data.length })) {
        return {
          refusal: promptText('bots/tools-peer-messages.refused-image-unreadable', {
            name: image.name,
          }),
        };
      }
      sources.push({ image, data });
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
    toBotId: string,
  ): Promise<BotAttachment> {
    const copy = BotAttachmentEntity.upload(
      {
        organizationId: source.organizationId,
        botId: toBotId,
        uploadedByUserId: null,
        mimeType: source.mimeType,
        sizeBytes: data.length,
        name: source.name,
      },
      source.storageKey.split('.').pop() ?? 'bin',
    );
    await this.files.store(copy.storageKey, data, copy.mimeType);
    try {
      await this.attachments.insert(copy);
    } catch (error) {
      await this.files.remove(copy.storageKey).catch(() => undefined);
      throw error;
    }
    return copy.toMessageAttachment();
  }
}
