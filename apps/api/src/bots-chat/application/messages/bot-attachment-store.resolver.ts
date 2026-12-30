import { Inject, Injectable } from '@nestjs/common';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';

/** What an attachment is made of; its size is that of its bytes. */
export type NewBotAttachment = Omit<
  Parameters<typeof BotAttachmentEntity.upload>[0],
  'sizeBytes'
> & {
  bytes: Buffer;
  /** The stored file's, with no dot. */
  extension: string;
};

/**
 * Stores an attachment, which no message carries yet: the one that queues it
 * claims it, and the daily sweep deletes one that none does. The bytes go
 * first and the row after them, so no row names a file that is not there, and
 * bytes whose row was refused are taken back.
 */
@Injectable()
export class BotAttachmentStoreResolver {
  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
  ) {}

  async store({ bytes, extension, ...props }: NewBotAttachment): Promise<BotAttachmentEntity> {
    const attachment = BotAttachmentEntity.upload({ ...props, sizeBytes: bytes.length }, extension);
    await this.files.store(attachment.storageKey, bytes, attachment.mimeType);
    try {
      await this.attachments.insert(attachment);
    } catch (error) {
      await this.files.remove(attachment.storageKey).catch(() => undefined);
      throw error;
    }
    return attachment;
  }
}
