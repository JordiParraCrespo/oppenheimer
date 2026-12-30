import { Inject, Injectable } from '@nestjs/common';
import type { BotAttachment } from '@oppenheimer/shared';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';
import type { BotShownImagesPort, ShownImage } from './bot-shown-images.port';

/** The bytes first, then the row; bytes whose row was refused are taken back. */
@Injectable()
export class BotShownImagesResolver implements BotShownImagesPort {
  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
  ) {}

  async store({ bytes, extension, ...image }: ShownImage): Promise<BotAttachment> {
    const attachment = BotAttachmentEntity.upload(
      // No person uploaded it: a bot found it.
      { ...image, uploadedByUserId: null, sizeBytes: bytes.length },
      extension,
    );
    await this.files.store(attachment.storageKey, bytes, image.mimeType);
    try {
      await this.attachments.insert(attachment);
    } catch (error) {
      await this.files.remove(attachment.storageKey).catch(() => undefined);
      throw error;
    }
    return attachment.toMessageAttachment();
  }
}
