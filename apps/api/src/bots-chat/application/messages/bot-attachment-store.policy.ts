import { Inject, Injectable, Logger } from '@nestjs/common';
import { loggedError } from '@oppenheimer/backend-core';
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
 * Stores an attachment, which no message carries yet: the message that
 * comes to carry it claims it when it is saved, and the daily sweep deletes
 * one that none does. The bytes go first and the row after them, so no row
 * names a file that is not there. Bytes whose row was refused are taken back,
 * or named in the log when the storage refuses that too.
 */
@Injectable()
export class BotAttachmentStorePolicy {
  private readonly logger = new Logger(BotAttachmentStorePolicy.name);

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
      await this.files.remove(attachment.storageKey).catch((notRemoved: unknown) => {
        // No row names the file, so the sweep never finds it: its key is said here.
        this.logger.warn({
          message: 'A chat image whose row was refused is left in storage',
          attachmentId: attachment.id,
          storageKey: attachment.storageKey,
          error: loggedError(notRemoved),
        });
      });
      throw error;
    }
    return attachment;
  }
}
