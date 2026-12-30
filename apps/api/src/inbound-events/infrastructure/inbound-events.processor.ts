import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommandBus } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Job, Queue } from 'bullmq';
import { purgeInBatches } from '../../config/purge-in-batches';
import type { RetentionConfig } from '../../config/retention.config';
import { ProcessInboundDeliveryCommand } from '../commands/process-inbound-delivery/process-inbound-delivery.command';
import { PROCESS_DELIVERY_JOB } from '../database/inbound-event.repository';
import type { InboundEventRepositoryPort } from '../database/inbound-event.repository.port';
// A domain constant, not a `retention` knob: `isBeyondReplayWindow` counts from it.
import { DELIVERY_RETENTION_DAYS } from '../domain/delivery-retention.policy';
import { INBOUND_EVENT_REPOSITORY } from '../inbound-events.di-tokens';

const PURGE_JOB = 'purge';
const SWEEP_JOB = 'sweep';
const SCHEDULER_ID = 'inbound-events-retention-daily';
const SWEEP_SCHEDULER_ID = 'inbound-events-sweep';
/** A delivery unprocessed this long has outlived its job's retries. */
const STALE_AFTER = Duration.minutes(15);
/** Past this it is not going to process; it is marked failed for a replay. */
const ABANDON_AFTER = Duration.days(1);
const SWEEP_BATCH = 500;

/**
 * The hub's worker: processes stored deliveries (staged on the outbox by the
 * receive path, so a job is never lost between a commit and Redis), sweeps
 * every five minutes for deliveries whose job ran out of retries, and once a
 * day purges what retention says is not kept. One queue for all three,
 * because all are the hub's own work on its own tables.
 */
@Processor(QUEUE_NAMES.INBOUND_EVENTS)
export class InboundEventsProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(InboundEventsProcessor.name);

  constructor(
    private readonly commandBus: CommandBus,
    @Inject(INBOUND_EVENT_REPOSITORY)
    private readonly store: InboundEventRepositoryPort,
    @InjectQueue(QUEUE_NAMES.INBOUND_EVENTS)
    private readonly queue: Queue,
    private readonly config: ConfigService,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    // 04:23 UTC, off the hour and away from the hosts purge at 03:17.
    await this.queue.upsertJobScheduler(
      SCHEDULER_ID,
      { pattern: '23 4 * * *', tz: 'UTC' },
      { name: PURGE_JOB },
    );
    await this.queue.upsertJobScheduler(
      SWEEP_SCHEDULER_ID,
      { every: Duration.minutes(5).toMilliseconds() },
      { name: SWEEP_JOB },
    );
  }

  async process(job: Job<{ inboundDeliveryId?: string }>): Promise<unknown> {
    if (job.name === PROCESS_DELIVERY_JOB && job.data.inboundDeliveryId) {
      return this.commandBus.execute(
        new ProcessInboundDeliveryCommand({ inboundDeliveryId: job.data.inboundDeliveryId }),
      );
    }
    if (job.name === PURGE_JOB) return this.purge();
    if (job.name === SWEEP_JOB) {
      const now = Time.now();
      return this.store.restageUnprocessed(
        now.subtract(STALE_AFTER).toDate(),
        now.subtract(ABANDON_AFTER).toDate(),
        SWEEP_BATCH,
      );
    }
    this.logger.warn({ message: 'Unknown inbound-events job', name: job.name });
    return null;
  }

  private async purge(): Promise<{ deliveries: number; events: number }> {
    const retention = this.config.getOrThrow<RetentionConfig>('retention');
    const now = Time.now();
    const deliveryCutoff = now.subtract(Duration.days(DELIVERY_RETENTION_DAYS)).toDate();
    // Normalized events: the trigger preview's week, with room to debug a recent run.
    const eventCutoff = now.subtract(Duration.days(retention.inboundEventDays)).toDate();
    const deliveries = await purgeInBatches(
      (limit) => this.store.deleteDeliveriesBefore(deliveryCutoff, limit),
      retention,
    );
    const events = await purgeInBatches(
      (limit) => this.store.deleteEventsBefore(eventCutoff, limit),
      retention,
    );
    this.logger.log({ message: 'inbound-events retention ran', deliveries, events });
    return { deliveries, events };
  }
}
