import { hostname } from 'node:os';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { type OutboxMessageRecord, OutboxRelay, OutboxService } from '@oppenheimer/backend-ddd';
import type { JobsOptions, Queue } from 'bullmq';
import { OUTBOX_ONE_PENDING_PER_AGGREGATE, OUTBOX_QUEUES } from '../../queue/queue.di-tokens';

/**
 * NestJS host for the `OutboxRelay` from `@oppenheimer/backend-ddd`: `event` rows are
 * re-emitted on the in-process `EventEmitter2` bus keyed by event class name, `queue`
 * rows are added to the BullMQ queue named by `topic`.
 *
 * `OutboxService` wakes it right after a staging transaction commits, so delivery
 * stays in-process fast without the request waiting on it; a background poll reclaims
 * rows whose process died between commit and delivery, the case the outbox exists for.
 */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(OutboxRelayService.name);
  private readonly relay: OutboxRelay;

  constructor(
    outbox: OutboxService,
    private readonly eventEmitter: EventEmitter2,
    // Every queue `QueueModule` registers as `stagedOnOutbox`, keyed by name.
    @Inject(OUTBOX_QUEUES) private readonly queues: ReadonlyMap<string, Queue>,
    // Those of them that keep one pending job per aggregate (`onePendingPerAggregate`).
    @Inject(OUTBOX_ONE_PENDING_PER_AGGREGATE)
    private readonly onePendingPerAggregate: ReadonlySet<string>,
  ) {
    this.relay = new OutboxRelay(outbox, (message) => this.publish(message), {
      owner: `${hostname()}:${process.pid}`,
      logger: this.logger,
    });
  }

  onApplicationBootstrap(): void {
    this.relay.start();
  }

  /**
   * Before the shutdown phase proper, which closes the queues and takes the
   * listeners off the bus: a row published after that fails, or reaches
   * nobody and is marked delivered.
   */
  async beforeApplicationShutdown(): Promise<void> {
    await this.relay.stop();
  }

  private async publish(message: OutboxMessageRecord): Promise<void> {
    if (message.channel === 'queue') {
      const queue = message.topic ? this.queues.get(message.topic) : undefined;
      if (!queue) {
        // allow(plain-error): the relay catches it and tries the row again; no client waits for a delivery
        throw new Error(`No BullMQ queue registered for outbox topic "${message.topic}"`);
      }
      // The outbox row id doubles as the BullMQ job id: if the process dies
      // between `queue.add` and `markProcessed`, the reclaimed row re-adds the
      // same job id and BullMQ deduplicates instead of running it twice.
      await queue.add(message.eventName, message.payload, {
        jobId: message.id,
        ...this.deduplicationOf(message),
      });
      return;
    }
    // Listeners receive the deserialized event payload — a plain object with
    // the same fields the original DomainEvent instance carried.
    await this.eventEmitter.emitAsync(message.eventName, message.payload);
  }

  /**
   * For a queue that keeps one pending job per aggregate, the BullMQ
   * deduplication that folds this row into the job already waiting or delayed
   * for its aggregate, or keeps it for after the one running. The id names the
   * queue, the job and the aggregate, so two aggregates never share one.
   */
  private deduplicationOf(message: OutboxMessageRecord): Pick<JobsOptions, 'deduplication'> {
    if (!message.topic || !message.aggregateId) return {};
    if (!this.onePendingPerAggregate.has(message.topic)) return {};
    return {
      deduplication: {
        id: `${message.topic}:${message.eventName}:${message.aggregateId}`,
        keepLastIfActive: true,
      },
    };
  }
}
