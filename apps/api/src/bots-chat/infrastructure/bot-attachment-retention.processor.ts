import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import { PurgeBotAttachmentsCommand } from '../commands/purge-bot-attachments/purge-bot-attachments.command';

const SCHEDULER_ID = 'bot-attachment-retention-daily';

/**
 * The daily sweep of the chat images no message carries. A BullMQ job
 * scheduler is one Redis entry, so it runs once a day however many replicas
 * there are.
 */
@Processor(QUEUE_NAMES.BOT_ATTACHMENT_RETENTION)
export class BotAttachmentRetentionProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly commandBus: CommandBus,
    @InjectQueue(QUEUE_NAMES.BOT_ATTACHMENT_RETENTION)
    private readonly queue: Queue,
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
    const attachments = await this.commandBus.execute<PurgeBotAttachmentsCommand, number>(
      new PurgeBotAttachmentsCommand(),
    );
    return { attachments };
  }
}
