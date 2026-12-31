import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Clock, Duration } from '@oppenheimer/backend-core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import { purgeInBatches } from '../../config/purge-in-batches';
import type { RetentionConfig } from '../../config/retention.config';
import type { HostMetadataRepositoryPort } from '../database/host-metadata.repository.port';
import { HOST_METADATA_REPOSITORY } from '../hosts.di-tokens';

const SCHEDULER_ID = 'host-retention-daily';

/**
 * Deletes what a host's metadata does not keep, in batches: networks unseen for
 * `retention.hostNetworkDays` (never a host's current one), the same addresses
 * where a timeline entry still names them (the entry stays, without the address),
 * and timeline entries past `retention.hostTimelineDays`.
 *
 * A BullMQ job scheduler, not a timer per process: one entry in Redis, so however
 * many replicas run, the purge runs once a day. Upserting it at boot is idempotent.
 */
@Processor(QUEUE_NAMES.HOST_RETENTION)
export class HostRetentionProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(HostRetentionProcessor.name);

  constructor(
    @Inject(HOST_METADATA_REPOSITORY)
    private readonly metadata: HostMetadataRepositoryPort,
    @InjectQueue(QUEUE_NAMES.HOST_RETENTION)
    private readonly queue: Queue,
    private readonly config: ConfigService,
    private readonly clock: Clock,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    // 03:17 UTC: off the hour, when every other cron in the world fires.
    await this.queue.upsertJobScheduler(
      SCHEDULER_ID,
      { pattern: '17 3 * * *', tz: 'UTC' },
      { name: 'purge' },
    );
  }

  async process(): Promise<{ networks: number; addresses: number; timeline: number }> {
    const retention = this.config.getOrThrow<RetentionConfig>('retention');
    const now = this.clock.now();
    // An IP address is personal data: where a laptop has been is kept only so
    // long past its last use. The timeline answers "what changed this season".
    const networkCutoff = now.subtract(Duration.days(retention.hostNetworkDays)).toDate();
    const timelineCutoff = now.subtract(Duration.days(retention.hostTimelineDays)).toDate();
    const networks = await purgeInBatches(
      (limit) => this.metadata.deleteNetworksUnseenSince(networkCutoff, limit),
      retention,
    );
    const addresses = await purgeInBatches(
      (limit) => this.metadata.clearTimelineAddressesUnseenSince(networkCutoff, limit),
      retention,
    );
    const timeline = await purgeInBatches(
      (limit) => this.metadata.deleteTimelineBefore(timelineCutoff, limit),
      retention,
    );
    this.logger.log({ message: 'host retention ran', networks, addresses, timeline });
    return { networks, addresses, timeline };
  }
}
