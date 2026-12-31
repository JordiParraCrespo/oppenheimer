import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Clock, Duration, loggedError } from '@oppenheimer/backend-core';
import type { KeysetCursor } from '@oppenheimer/backend-ddd';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import type { RetentionConfig } from '../../config/retention.config';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../database/bot-attachment.repository.port';
import {
  BOT_ATTACHMENT_UNSENT_TTL_MS,
  type BotAttachmentEntity,
} from '../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from './bot-attachment-files.port';

const SCHEDULER_ID = 'bot-attachment-retention-daily';

/**
 * The daily sweep of chat images no message carries that
 * are older than a day: uploads never sent, and images whose message was
 * cleared or whose bot or workspace was deleted. A file in storage outlives
 * any cascade, so the row waits for this: the file first, then the row, in
 * batches through `IDX_bot_attachment_unclaimed`. A row whose file could not
 * be deleted is left as it was for the next night, and the night goes on
 * after it: each batch resumes after the last row the one before it read, so
 * files storage keeps refusing never stand in front of the rest, and no row
 * is read twice in a night. The night stops when the rows run out or after
 * `maxBatches` reads of `batchSize`; a refused row is tried again from the
 * front the next night. A send cannot claim an image this
 * old (`BOT_ATTACHMENT_SEND_WINDOW_MS`), so no file is deleted under a
 * message that just claimed it. A BullMQ job scheduler is one Redis
 * entry, so it runs once a day however many replicas there are.
 */
@Processor(QUEUE_NAMES.BOT_ATTACHMENT_RETENTION)
export class BotAttachmentRetentionProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(BotAttachmentRetentionProcessor.name);

  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
    @InjectQueue(QUEUE_NAMES.BOT_ATTACHMENT_RETENTION)
    private readonly queue: Queue,
    private readonly config: ConfigService,
    private readonly clock: Clock,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    // 05:29 UTC, away from the other purges.
    await this.queue.upsertJobScheduler(
      SCHEDULER_ID,
      { pattern: '29 5 * * *', tz: 'UTC' },
      { name: 'purge' },
    );
  }

  async process(): Promise<{ attachments: number }> {
    const cutoff = this.clock
      .now()
      .subtract(Duration.milliseconds(BOT_ATTACHMENT_UNSENT_TTL_MS))
      .toDate();
    const { batchSize, maxBatches } = this.config.getOrThrow<RetentionConfig>('retention');
    let attachments = 0;
    let after: KeysetCursor | undefined;
    for (let i = 0; i < maxBatches; i += 1) {
      const page = await this.attachments.findUnclaimedBefore(cutoff, batchSize, after);
      attachments += await this.purge(page.items);
      if (!page.next) break;
      after = page.next;
    }
    this.logger.log({ message: 'bot attachment retention ran', attachments });
    return { attachments };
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
