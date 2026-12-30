import { BullModule, getQueueToken, type RegisterQueueOptions } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import {
  BOT_TURN_JOB_OPTIONS,
  DURABLE_JOB_OPTIONS,
  EMAIL_JOB_OPTIONS,
} from '../config/queue-options.config';
import { ProfileModule } from '../profile/profile.module';
import { EmailProcessor } from './infrastructure/email.processor';
import { EmailJobMapper } from './infrastructure/email-job.mapper';
import { JobFailureReportingAdapter } from './infrastructure/job-failure-reporting.adapter';
import { OUTBOX_ONE_PENDING_PER_AGGREGATE, OUTBOX_QUEUES } from './queue.di-tokens';

interface QueueRegistration extends RegisterQueueOptions {
  name: string;
  /**
   * Other modules stage its jobs on the outbox (`OutboxService.stageJob`), so
   * the relay holds a handle on it. A `queue` row whose topic is not one of
   * these fails delivery, is retried and then parked.
   */
  stagedOnOutbox?: true;
  /**
   * Every job of this queue redoes its aggregate's owed work from what it
   * reads when it runs, so one waiting or delayed job per aggregate covers
   * every row staged for it meanwhile. The relay adds such a row under BullMQ
   * deduplication keyed by job name and aggregate id: while one is waiting or
   * delayed (a rate limit's wait, a retry's backoff) the others fold into it,
   * and one added while it runs is kept and queued once it ends, so work owed
   * after its read is not dropped. A row with no aggregate id is added as is.
   */
  onePendingPerAggregate?: true;
}

const QUEUE_REGISTRATIONS: readonly QueueRegistration[] = [
  { name: QUEUE_NAMES.EMAIL, defaultJobOptions: EMAIL_JOB_OPTIONS, stagedOnOutbox: true },
  // The retries of a queue the outbox feeds are the queue's (see `DURABLE_JOB_OPTIONS`).
  {
    name: QUEUE_NAMES.INBOUND_EVENTS,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  {
    name: QUEUE_NAMES.AUTOMATION_RUNS,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  { name: QUEUE_NAMES.BOT_TURNS, defaultJobOptions: BOT_TURN_JOB_OPTIONS, stagedOnOutbox: true },
  {
    name: QUEUE_NAMES.BOT_BACKGROUND_TURNS,
    defaultJobOptions: BOT_TURN_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  // An approved call is keyed by its approval, so a retry runs it once.
  { name: QUEUE_NAMES.BOT_APPROVALS, defaultJobOptions: DURABLE_JOB_OPTIONS, stagedOnOutbox: true },
  // A summary write is conditional on the version it read, so a retry never moves it back;
  // a fold reads the bot's whole uncovered conversation, so one pending per bot is enough.
  {
    name: QUEUE_NAMES.BOT_SUMMARIES,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
    onePendingPerAggregate: true,
  },
  { name: QUEUE_NAMES.BOT_DREAMS, defaultJobOptions: DURABLE_JOB_OPTIONS, stagedOnOutbox: true },
  // A stall check queues its wake under a key, so a retry tells the bot once.
  {
    name: QUEUE_NAMES.BOT_STALL_CHECKS,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  // A look queues its turn keyed by its chain and step, so a retry wakes the bot once.
  {
    name: QUEUE_NAMES.BOT_CHECK_BACKS,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  // A wake is claimed by its id in the session's log, so a retry types it once.
  {
    name: QUEUE_NAMES.SESSION_WAKES,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  // Checks whether a live session is still quiet at its unattended threshold; generation-checked by activitySeq.
  {
    name: QUEUE_NAMES.SESSION_IDLE_CHECKS,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  // A reply is claimed before it is sent, so a retry sends it once.
  {
    name: QUEUE_NAMES.CLOUD_REPLY_WAKES,
    defaultJobOptions: DURABLE_JOB_OPTIONS,
    stagedOnOutbox: true,
  },
  // Scheduler-driven queues (the automation tick, the daily purges): the
  // root defaults from `app.module.ts`.
  { name: QUEUE_NAMES.HOST_RETENTION },
  { name: QUEUE_NAMES.AUTOMATION_SCHEDULES },
  { name: QUEUE_NAMES.AUTOMATION_RETENTION },
  { name: QUEUE_NAMES.OUTBOX_RETENTION },
  { name: QUEUE_NAMES.BOT_ATTACHMENT_RETENTION },
  { name: QUEUE_NAMES.MAIL_MINUTE },
  // A reconcile reads GitHub again and a refresh reads one pull request: a
  // lost job is the next tick's, so neither is staged on the outbox.
  { name: QUEUE_NAMES.PULL_REQUEST_SYNC },
];

const OUTBOX_QUEUE_NAMES = QUEUE_REGISTRATIONS.filter((queue) => queue.stagedOnOutbox).map(
  (queue) => queue.name,
);

const ONE_PENDING_PER_AGGREGATE: ReadonlySet<string> = new Set(
  QUEUE_REGISTRATIONS.filter((queue) => queue.stagedOnOutbox && queue.onePendingPerAggregate).map(
    (queue) => queue.name,
  ),
);

/**
 * The only place a BullMQ queue is registered. A module that adds jobs to a
 * queue, or runs its worker, imports this module; it never calls
 * `BullModule.registerQueue` itself. Registrations with different options
 * become separate `Queue` instances — each with its own options and its own
 * Redis connection — and `@InjectQueue` hands a provider whichever one its own
 * module imported, so a second registration silently drops retries and
 * retention. Exporting `BullModule` re-exports every queue token below.
 *
 * It also reports every job that fails for good (`JobFailureReportingAdapter`),
 * whichever module's processor ran it.
 *
 * It also hands the outbox relay its queues (`OUTBOX_QUEUES`): a queue whose
 * jobs are staged on the outbox says so in its registration, and the relay
 * needs no edit for it.
 */
@Module({
  imports: [
    // `LocaleResolver`: the email worker writes in the recipient's saved language.
    ProfileModule,
    // `JobFailureReportingAdapter` finds every processor's worker through it.
    DiscoveryModule,
    BullModule.registerQueue(
      ...QUEUE_REGISTRATIONS.map(({ stagedOnOutbox, onePendingPerAggregate, ...queue }) => queue),
    ),
  ],
  providers: [
    EmailProcessor,
    EmailJobMapper,
    JobFailureReportingAdapter,
    {
      provide: OUTBOX_QUEUES,
      useFactory: (...queues: Queue[]): ReadonlyMap<string, Queue> =>
        new Map(OUTBOX_QUEUE_NAMES.map((name, index) => [name, queues[index]])),
      inject: OUTBOX_QUEUE_NAMES.map((name) => getQueueToken(name)),
    },
    { provide: OUTBOX_ONE_PENDING_PER_AGGREGATE, useValue: ONE_PENDING_PER_AGGREGATE },
  ],
  exports: [BullModule, OUTBOX_QUEUES, OUTBOX_ONE_PENDING_PER_AGGREGATE],
})
export class QueueModule {}
