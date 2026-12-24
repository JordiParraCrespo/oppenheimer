import type { DataSource, EntityManager } from 'typeorm';
import type { DomainEvent } from '../domain-event.base';
import { loggedError } from '../logged-error';
import { type OutboxBacklog, OutboxDeliveryRepository } from './outbox-delivery.repository';
import type { OutboxLogger } from './outbox-log';
import {
  type OutboxChannel,
  type OutboxMessageRecord,
  OutboxMessageSchema,
} from './outbox-message';

export type { OutboxBacklog };

export interface OutboxServiceOptions {
  /** Attempts before a row is parked as `failed` for inspection. */
  maxAttempts?: number;
  /** First retry delay; doubles per attempt. */
  baseRetryDelayMs?: number;
  /** Ceiling for the exponential backoff. */
  maxRetryDelayMs?: number;
  logger?: OutboxLogger;
}

export interface StageJobParams {
  /** BullMQ queue name the relay should hand this row to. */
  queue: string;
  jobName: string;
  payload: Record<string, unknown>;
  /** Why this job is owed — recorded on the row so it is self-explaining. */
  reason: string;
  aggregateId?: string;
  /**
   * The correlation id of what owes the job, passed by the caller the way an
   * event carries `metadata.correlationId`: a command's
   * `metadata.correlationId`, or the event's when a handler stages it. `null`
   * for work nothing traceable caused (a sweep re-staging lost jobs). Never
   * read from ambient context here, so a job staged outside a request cannot
   * pick up whatever scope happens to be open.
   */
  correlationId: string | null;
  /** Earliest delivery time; defaults to now. */
  availableAt?: Date;
}

/**
 * Rows one `INSERT` of `stageJobs` carries. A row binds at most ten values and
 * Postgres takes 65,535 per statement, so a chunk is far from either limit and
 * a sweep's whole batch is one or two statements.
 */
const STAGE_CHUNK = 500;

export interface ClaimOptions {
  batchSize?: number;
  /** Lease duration; a claim whose owner dies is reclaimable after this. */
  leaseMs?: number;
}

/**
 * The slice of `AggregateRoot` that `writeWithEvents` needs: any aggregate
 * that collects domain events and can be told they were taken over.
 */
export interface EventfulAggregate {
  readonly domainEvents: readonly DomainEvent[];
  clearEvents(): void;
}

const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_BASE_RETRY_DELAY_MS = 5_000;
const DEFAULT_MAX_RETRY_DELAY_MS = 15 * 60_000;
const DEFAULT_BATCH_SIZE = 20;
/** Lease a claim holds before another relay may take the row; the relay renews it while it delivers. */
export const DEFAULT_LEASE_MS = 30_000;

/**
 * Transactional outbox: side effects (domain events, queued jobs) are written
 * as rows **inside the same transaction** as the state change that owes them,
 * closing the `commit(); enqueue();` window in which a Redis blip or a killed
 * process silently loses the side effect.
 *
 * A relay (see `OutboxRelay`) later claims pending rows with
 * `FOR UPDATE SKIP LOCKED` — so multiple API replicas lease disjoint rows —
 * and delivers them to their real destination (EventEmitter2 or BullMQ).
 * Leases expire, so work owned by a process that died is reclaimed rather
 * than stuck.
 *
 * This class owns the transaction, what was staged on it, the wake after its
 * commit and the retry decision. What becomes of a row once it is stored (its
 * lease, outcome, count and deletion) is `OutboxDeliveryRepository`'s SQL.
 */
export class OutboxService {
  private readonly maxAttempts: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly logger?: OutboxLogger;
  private readonly deliveries: OutboxDeliveryRepository;
  private drainer?: () => Promise<unknown>;
  /**
   * The managers of the transactions `transaction()` has open, each with
   * whether anything was staged on it yet. A manager a caller opened itself is
   * not a key and is never recorded.
   */
  private readonly staged = new WeakMap<EntityManager, boolean>();

  constructor(
    private readonly dataSource: DataSource,
    options: OutboxServiceOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
    this.logger = options.logger;
    this.deliveries = new OutboxDeliveryRepository(dataSource);
  }

  /**
   * Run `work` in one transaction and, **after it commits**, wake the relay
   * if anything was staged on its manager (`stageEvents` with at least one
   * event, or `stageJob`). A rollback never wakes, and neither does a commit
   * that staged nothing. This is the one place the "stage, commit, then wake"
   * bookkeeping lives: a repository that locks, asks and writes in its own
   * statements does them all on `manager` and stages on it, and says nothing
   * about waking.
   *
   * ```ts
   * return this.outbox.transaction(async (manager) => {
   *   await manager.query(`UPDATE …`, […]);
   *   await this.outbox.stageEvents(manager, aggregate.domainEvents);
   *   return outcome;
   * });
   * ```
   *
   * Clearing an aggregate's events stays with the caller: after this resolves,
   * and only on success.
   */
  async transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    let staged = false;
    const result = await this.dataSource.transaction(async (manager) => {
      this.staged.set(manager, false);
      try {
        return await work(manager);
      } finally {
        staged = this.staged.get(manager) === true;
        this.staged.delete(manager);
      }
    });
    // Only reached once the transaction committed: a throw from `work` or
    // from the commit itself rejects above, and nothing is woken for rows
    // that never landed.
    if (staged) this.wake();
    return result;
  }

  /**
   * Run a repository write and stage the aggregates' collected domain events
   * **inside one transaction**, so the state change and the events it owes
   * commit or roll back together. After commit the relay is woken to deliver
   * soon, without waiting for it; if delivery fails, the rows stay pending and
   * the relay's poll retries them. Writes with no events skip the explicit
   * transaction — a single statement is already atomic.
   *
   * This is the write path `TypeOrmRepositoryBase` is built on:
   *
   * ```ts
   * await this.outbox.writeWithEvents([entity], (manager) =>
   *   manager.getRepository(UserOrmEntity).save(record),
   * );
   * ```
   */
  async writeWithEvents<T>(
    entities: readonly EventfulAggregate[],
    write: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const events = entities.flatMap((e) => e.domainEvents);
    if (events.length === 0) return write(this.dataSource.manager);
    const result = await this.transaction(async (manager) => {
      const value = await write(manager);
      await this.stageEvents(manager, events);
      return value;
    });
    for (const entity of entities) entity.clearEvents();
    return result;
  }

  /** Stage events on the caller's transaction, so they commit or roll back with its write. */
  async stageEvents(manager: EntityManager, events: readonly DomainEvent[]): Promise<void> {
    if (events.length === 0) return;
    const rows = events.map((event) => {
      const eventName = event.constructor.name;
      return this.buildRow({
        channel: 'event',
        topic: null,
        eventName,
        aggregateId: event.aggregateId,
        payload: JSON.parse(JSON.stringify(event)) as Record<string, unknown>,
        reason:
          event.reason ??
          `${eventName} raised by aggregate ${event.aggregateId}; owed to its subscribed listeners`,
        correlationId: event.metadata.correlationId,
        availableAt: undefined,
      });
    });
    const repository = manager.getRepository(OutboxMessageSchema);
    // Cast around TypeORM's `QueryDeepPartialEntity` recursion, which cannot
    // represent the free-form `payload` jsonb (Record<string, unknown>).
    await repository.insert(rows as Parameters<typeof repository.insert>[0]);
    this.markStaged(manager);
  }

  /**
   * Write a BullMQ job to the outbox inside the caller's transaction. The
   * relay enqueues it after commit, so "state committed but job never made it
   * to Redis" cannot happen.
   */
  async stageJob(manager: EntityManager, params: StageJobParams): Promise<void> {
    const repository = manager.getRepository(OutboxMessageSchema);
    // Same `QueryDeepPartialEntity` cast as `stageEvents`.
    await repository.insert(this.jobRow(params) as Parameters<typeof repository.insert>[0]);
    this.markStaged(manager);
  }

  /**
   * `stageJob` for many jobs, in one multi-row insert per `STAGE_CHUNK`: what a
   * sweep that owes a job per row it claimed calls. All on the caller's
   * transaction, so a chunk that fails takes the earlier ones, and the claim,
   * back with it. No jobs stages nothing and wakes nothing.
   */
  async stageJobs(manager: EntityManager, jobs: readonly StageJobParams[]): Promise<void> {
    if (jobs.length === 0) return;
    const repository = manager.getRepository(OutboxMessageSchema);
    for (let start = 0; start < jobs.length; start += STAGE_CHUNK) {
      const rows = jobs.slice(start, start + STAGE_CHUNK).map((job) => this.jobRow(job));
      // Same `QueryDeepPartialEntity` cast as `stageEvents`.
      await repository.insert(rows as Parameters<typeof repository.insert>[0]);
    }
    this.markStaged(manager);
  }

  /** Record a staged row on a `transaction()` manager; any other is left alone. */
  private markStaged(manager: EntityManager): void {
    if (this.staged.has(manager)) this.staged.set(manager, true);
  }

  /**
   * Lease a batch of due rows for `owner`, oldest first. Concurrent relays get
   * disjoint rows, a row whose previous lease lapsed is claimed again (that is
   * the crash recovery), and the claim itself consumes an attempt.
   */
  async claim(owner: string, options: ClaimOptions = {}): Promise<OutboxMessageRecord[]> {
    return this.deliveries.claim(
      owner,
      options.batchSize ?? DEFAULT_BATCH_SIZE,
      options.leaseMs ?? DEFAULT_LEASE_MS,
    );
  }

  /**
   * Renew `owner`'s lease on `ids` to `leaseMs` from now, and return the ids it
   * still held. The relay calls it on a timer while it delivers a batch, so a
   * listener slower than the lease keeps its rows instead of another replica
   * claiming and running them again. A row whose lease `owner` already lost (it
   * lapsed and another relay claimed it) or that is no longer pending is left
   * alone and missing from the result.
   */
  async extendLease(owner: string, ids: readonly string[], leaseMs: number): Promise<string[]> {
    return this.deliveries.extendLease(owner, ids, leaseMs);
  }

  /**
   * Mark delivered rows, releasing their leases, and return the ids it marked.
   * With `owner`, only rows that owner still leases are marked: a row another
   * relay claimed after this one lost the lease is that relay's to finish, and
   * is missing from the result (the same shape as `extendLease`).
   */
  async markProcessed(ids: readonly string[], owner?: string): Promise<string[]> {
    return this.deliveries.markProcessed(ids, owner);
  }

  /**
   * Delete up to `batch` delivered rows created before `cutoff`, and return how
   * many went. The retention job calls it in a loop until a batch comes back
   * short. `pending` rows are owed and `failed` rows are the inspection trail;
   * neither is ever deleted here.
   */
  async deleteProcessedBefore(cutoff: Date, batch: number): Promise<number> {
    return this.deliveries.deleteProcessedBefore(cutoff, batch);
  }

  /**
   * The outbox's backlog from one snapshot: how many rows are owed
   * (`pending`), how many are parked for a person (`failed`), and when the
   * oldest **due** pending row became available (`null` when none is due yet).
   */
  async backlog(): Promise<OutboxBacklog> {
    return this.deliveries.backlog();
  }

  /**
   * Record a delivery failure. The row goes back to `pending` with an
   * exponential-backoff `availableAt` until `maxAttempts` is exhausted, then
   * parks as `failed` — kept, with its reason and last error, rather than
   * dropped. A failure from a claim that has since been lost changes nothing.
   */
  async markFailed(message: OutboxMessageRecord, error: string): Promise<void> {
    const exhausted = message.attempts >= this.maxAttempts;
    const delayMs = Math.min(
      this.baseRetryDelayMs * 2 ** Math.max(message.attempts - 1, 0),
      this.maxRetryDelayMs,
    );
    await this.deliveries.recordFailure(message, {
      status: exhausted ? 'failed' : 'pending',
      error,
      delayMs,
    });
  }

  /**
   * Register the relay's drain function so `wake()` can trigger an immediate
   * drain after a commit instead of waiting for the next poll.
   */
  registerDrainer(drainer: (() => Promise<unknown>) | undefined): void {
    this.drainer = drainer;
  }

  /**
   * Ask the relay to drain soon, if one is registered. `transaction()` and
   * `writeWithEvents()` call it after their commit; call it yourself only
   * after a transaction you opened some other way. Never waits for delivery
   * and never throws: the rows are durable and the relay's next poll retries
   * them, so neither the delivery backlog nor a delivery hiccup reaches the
   * request whose state change already committed. A caller does not know
   * when its listeners run.
   */
  wake(): void {
    if (!this.drainer) return;
    let drain: Promise<unknown>;
    try {
      drain = this.drainer();
    } catch (error) {
      this.warnDrainFailed(error);
      return;
    }
    void drain.catch((error: unknown) => this.warnDrainFailed(error));
  }

  private warnDrainFailed(error: unknown): void {
    this.logger?.warn({
      message: 'Outbox drain failed; rows stay pending for the next poll',
      error: loggedError(error),
    });
  }

  private jobRow(params: StageJobParams) {
    return this.buildRow({
      channel: 'queue',
      topic: params.queue,
      eventName: params.jobName,
      aggregateId: params.aggregateId ?? null,
      payload: params.payload,
      reason: params.reason,
      correlationId: params.correlationId,
      availableAt: params.availableAt,
    });
  }

  private buildRow(row: {
    channel: OutboxChannel;
    topic: string | null;
    eventName: string;
    aggregateId: string | null;
    payload: Record<string, unknown>;
    reason: string;
    correlationId: string | null;
    availableAt: Date | undefined;
  }) {
    return {
      channel: row.channel,
      topic: row.topic,
      eventName: row.eventName,
      aggregateId: row.aggregateId,
      payload: row.payload,
      reason: row.reason,
      correlationId: row.correlationId,
      status: 'pending' as const,
      ...(row.availableAt ? { availableAt: row.availableAt } : {}),
    };
  }
}
