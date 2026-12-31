import { Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration, loggedError } from '@oppenheimer/backend-core';
import type { KeysetCursor } from '@oppenheimer/backend-ddd';
import type { RetentionConfig } from '../../../config/retention.config';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import {
  BOT_ATTACHMENT_UNSENT_TTL_MS,
  type BotAttachmentEntity,
} from '../../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';
import { PurgeBotAttachmentsCommand } from './purge-bot-attachments.command';

/**
 * Deletes the chat images no message carries that are older than a day:
 * uploads never sent, and images whose message was cleared or whose bot or
 * workspace was deleted. A file in storage outlives any cascade, so the row
 * waits for this: the file first, then the row, in batches through
 * `IDX_bot_attachment_unclaimed`. A row whose file could not be deleted is
 * left as it was for the next night, and the night goes on after it: each
 * batch resumes after the last row the one before it read, so files storage
 * keeps refusing never stand in front of the rest, and no row is read twice in
 * a night. The night stops when the rows run out or after `maxBatches` reads
 * of `batchSize`; a refused row is tried again from the front the next night.
 * A send cannot claim an image this old (`BOT_ATTACHMENT_SEND_WINDOW_MS`), so
 * no file is deleted under a message that just claimed it. Answers how many
 * images went.
 */
@CommandHandler(PurgeBotAttachmentsCommand)
export class PurgeBotAttachmentsCommandHandler
  implements ICommandHandler<PurgeBotAttachmentsCommand, number>
{
  private readonly logger = new Logger(PurgeBotAttachmentsCommandHandler.name);

  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
    private readonly config: ConfigService,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const cutoff = this.clock
      .now()
      .subtract(Duration.milliseconds(BOT_ATTACHMENT_UNSENT_TTL_MS))
      .toDate();
    const { batchSize, maxBatches } = this.retention;
    let attachments = 0;
    let after: KeysetCursor | undefined;
    for (let i = 0; i < maxBatches; i += 1) {
      const page = await this.attachments.findUnclaimedBefore(cutoff, batchSize, after);
      attachments += await this.purge(page.items);
      if (!page.next) break;
      after = page.next;
    }
    this.logger.log({ message: 'bot attachment retention ran', attachments });
    return attachments;
  }

  private get retention(): RetentionConfig {
    return this.config.getOrThrow<RetentionConfig>('retention');
  }

  /** Each file, then the rows of the files that went; how many rows went. */
  private async purge(batch: readonly BotAttachmentEntity[]): Promise<number> {
    const removed: string[] = [];
    for (const attachment of batch) {
      try {
        await this.files.remove(attachment.storageKey);
        removed.push(attachment.id);
      } catch (error) {
        this.logger.warn({
          message: 'A chat image could not be deleted from storage',
          attachmentId: attachment.id,
          error: loggedError(error),
        });
      }
    }
    return this.attachments.deleteUnclaimed(removed);
  }
}
