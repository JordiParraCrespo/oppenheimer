import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { Job, type Queue } from 'bullmq';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { configStub } from '../../config/__tests__/config-stub';
import {
  BOT_TURN_JOB_OPTIONS,
  DEFAULT_JOB_OPTIONS,
  DURABLE_JOB_OPTIONS,
  EMAIL_JOB_OPTIONS,
} from '../../config/queue-options.config';
import { INBOUND_EVENT_REPOSITORY } from '../../inbound-events/inbound-events.di-tokens';
import { InboundEventsProcessor } from '../../inbound-events/infrastructure/inbound-events.processor';
import { ProfileModule } from '../../profile/profile.module';
import { EmailProcessor } from '../infrastructure/email.processor';
import { OUTBOX_ONE_PENDING_PER_AGGREGATE, OUTBOX_QUEUES } from '../queue.di-tokens';
import { QueueModule } from '../queue.module';

// The profile module's import graph reaches Better Auth, whose standalone
// email queue connects to Redis the moment it is imported.
vi.mock('../../auth/infrastructure/email-queue.util', () => ({
  emailQueue: { add: vi.fn(), close: vi.fn(), on: vi.fn() },
  enqueueEmailBestEffort: vi.fn(),
}));

const SRC = resolve(__dirname, '../..');

/**
 * Why is `QueueModule`'s doc; the regression was the inbound-events processor
 * handed a second `Queue` instance with no retention.
 */
describe('queue registration', () => {
  it('happens in QueueModule and nowhere else', () => {
    const registering = (readdirSync(SRC, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.module.ts'))
      .filter((file) => readFileSync(join(SRC, file), 'utf8').includes('registerQueue'))
      .map((file) => relative(SRC, join(SRC, file)));

    expect(registering).toEqual([join('queue', 'queue.module.ts')]);
  });

  /**
   * Stands in for `InboundEventsModule`: the real processor, provided in a
   * module that reaches its queue the way the real one does, through
   * `QueueModule`. The ORM behind its repository cannot boot here.
   */
  @Module({
    imports: [CqrsModule, QueueModule],
    providers: [
      InboundEventsProcessor,
      { provide: INBOUND_EVENT_REPOSITORY, useValue: {} },
      { provide: ConfigService, useValue: configStub() },
    ],
  })
  class InboundEventsStandInModule {}

  /** `ProfileModule` configures the ORM; the email worker is not built here. */
  @Module({})
  class ProfileStubModule {}

  describe('the queues providers receive', () => {
    let moduleRef: TestingModule;

    beforeAll(async () => {
      // Compiled, never initialised: no worker starts, and `lazyConnect`
      // keeps every queue off Redis, so there is no connection to close.
      moduleRef = await Test.createTestingModule({
        imports: [
          BullModule.forRoot({
            connection: { lazyConnect: true },
            defaultJobOptions: DEFAULT_JOB_OPTIONS,
          }),
          QueueModule,
          InboundEventsStandInModule,
        ],
      })
        .overrideModule(ProfileModule)
        .useModule(ProfileStubModule)
        .overrideProvider(EmailProcessor)
        .useValue({})
        .compile();
    });

    it('gives the inbound-events processor the durable queue', async () => {
      const queue = moduleRef.get<Queue>(getQueueToken(QUEUE_NAMES.INBOUND_EVENTS));
      expect(queue.opts.defaultJobOptions).toEqual(DURABLE_JOB_OPTIONS);

      // What the processor schedules its own work on is the queue it was handed:
      // a second instance would leave this one's method uncalled.
      const schedule = vi
        .spyOn(queue, 'upsertJobScheduler')
        .mockResolvedValue(new Job(queue, 'purge', {}));
      const processor = moduleRef.select(InboundEventsStandInModule).get(InboundEventsProcessor);
      await processor.onApplicationBootstrap();
      expect(schedule).toHaveBeenCalled();
      schedule.mockRestore();
    });

    it('hands the outbox relay every queue the outbox feeds, as the instance registered', () => {
      const queues = moduleRef.get<ReadonlyMap<string, Queue>>(OUTBOX_QUEUES);

      expect([...queues.keys()].sort()).toEqual(
        [
          QUEUE_NAMES.EMAIL,
          QUEUE_NAMES.INBOUND_EVENTS,
          QUEUE_NAMES.AUTOMATION_RUNS,
          QUEUE_NAMES.BOT_TURNS,
          QUEUE_NAMES.BOT_BACKGROUND_TURNS,
          QUEUE_NAMES.BOT_APPROVALS,
          QUEUE_NAMES.BOT_SUMMARIES,
          QUEUE_NAMES.BOT_DREAMS,
          QUEUE_NAMES.BOT_STALL_CHECKS,
          QUEUE_NAMES.BOT_CHECK_BACKS,
          QUEUE_NAMES.SESSION_WAKES,
          QUEUE_NAMES.SESSION_IDLE_CHECKS,
          QUEUE_NAMES.CLOUD_REPLY_WAKES,
        ].sort(),
      );
      for (const [name, queue] of queues) {
        expect(queue).toBe(moduleRef.get(getQueueToken(name)));
      }
    });

    // A summary fold rereads the bot's whole uncovered conversation; a turn, an
    // approval or a wake is one piece of work each and must never be folded.
    it('keeps one pending job per aggregate on the bot-summaries queue alone', () => {
      const queues = moduleRef.get<ReadonlySet<string>>(OUTBOX_ONE_PENDING_PER_AGGREGATE);

      expect([...queues]).toEqual([QUEUE_NAMES.BOT_SUMMARIES]);
    });

    it.each([
      [QUEUE_NAMES.EMAIL, EMAIL_JOB_OPTIONS],
      [QUEUE_NAMES.AUTOMATION_RUNS, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_TURNS, BOT_TURN_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_APPROVALS, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_SUMMARIES, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_DREAMS, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_STALL_CHECKS, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_CHECK_BACKS, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.SESSION_WAKES, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.SESSION_IDLE_CHECKS, DURABLE_JOB_OPTIONS],
      [QUEUE_NAMES.CLOUD_REPLY_WAKES, DURABLE_JOB_OPTIONS],
      // Scheduler-driven queues keep the root removal policy.
      [QUEUE_NAMES.HOST_RETENTION, DEFAULT_JOB_OPTIONS],
      [QUEUE_NAMES.AUTOMATION_SCHEDULES, DEFAULT_JOB_OPTIONS],
      [QUEUE_NAMES.AUTOMATION_RETENTION, DEFAULT_JOB_OPTIONS],
      [QUEUE_NAMES.OUTBOX_RETENTION, DEFAULT_JOB_OPTIONS],
      [QUEUE_NAMES.BOT_ATTACHMENT_RETENTION, DEFAULT_JOB_OPTIONS],
      [QUEUE_NAMES.MAIL_MINUTE, DEFAULT_JOB_OPTIONS],
    ])('gives the %s queue its options', (name, options) => {
      const queue = moduleRef.get<Queue>(getQueueToken(name));

      expect(queue.opts.defaultJobOptions).toEqual(options);
    });
  });
});
