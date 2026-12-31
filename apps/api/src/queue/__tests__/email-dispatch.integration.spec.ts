import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { ClockModule, Duration, Time } from '@oppenheimer/backend-core';
import { EmailRateLimitedError, EmailService } from '@oppenheimer/backend-email';
import { type ErrorReportContext, ErrorReporter } from '@oppenheimer/backend-error-reporting';
import { I18nService } from '@oppenheimer/backend-i18n';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import en from '@oppenheimer/translations/en/index.json';
import es from '@oppenheimer/translations/es/index.json';
import { type ConnectionOptions, Queue } from 'bullmq';
import { useTestRedis } from '../../__tests__/integration-services';
import {
  type EmailServiceFake,
  emailServiceFake,
} from '../../__tests__/platform-fakes.spec-support';
import { EMAIL_JOB_OPTIONS } from '../../config/queue-options.config';
import { localeResolverFake } from '../../profile/__tests__/profile-collaborators.spec-support';
import { LOCALE_RESOLVER } from '../../profile/profile.di-tokens';
import { EmailProcessor } from '../infrastructure/email.processor';
import { EmailJobMapper } from '../infrastructure/email-job.mapper';
import { JobFailureReportingAdapter } from '../infrastructure/job-failure-reporting.adapter';

const TO = 'ana.private@example.com';
const URL = 'https://app.example.com/open?token=secret-token';

/** Each job as its producer writes it today, so as it may already sit in Redis. */
const QUEUED = [
  { name: 'password-reset', data: { to: TO, userId: 'user-1', url: URL }, by: 'sendPasswordReset' },
  {
    name: 'email-verification',
    data: { to: TO, userId: 'user-1', url: URL },
    by: 'sendEmailVerification',
  },
  { name: 'welcome', data: { to: TO, userId: 'user-1', name: 'Ana' }, by: 'sendWelcome' },
  {
    name: 'invitation',
    data: {
      to: TO,
      organizationName: 'Acme',
      inviterName: 'Adri',
      role: 'member',
      organizationId: 'org-1',
      url: URL,
    },
    by: 'sendInvitation',
  },
  {
    name: 'host-paired',
    data: {
      to: TO,
      userId: 'user-1',
      hostId: 'host-1',
      hostName: 'Dev box',
      hostname: null,
      os: null,
      fingerprint: 'abcdef0123456789'.repeat(4),
      url: URL,
    },
    by: 'sendAction',
  },
  {
    name: 'host-network-changed',
    data: {
      to: TO,
      userId: 'user-1',
      hostId: 'host-1',
      hostName: 'optimus',
      fromNetwork: { ip: '10.0.0.4', countryCode: null, city: null, asn: null, asnOrg: null },
      toNetwork: { ip: '198.51.100.9', countryCode: 'FR', city: null, asn: 1, asnOrg: 'OVH' },
      url: URL,
    },
    by: 'sendAction',
  },
] as const;

/** The queue's own options with its ten-second backoff cut, so the retries run in the test. */
const FAST_RETRY = { backoff: { type: 'fixed', delay: 1 } };

class RecordingReporter extends ErrorReporter {
  readonly enabled = true;
  readonly reports: { error: unknown; context?: ErrorReportContext }[] = [];
  capture(error: unknown, context?: ErrorReportContext): string {
    this.reports.push({ error, context });
    return 'id';
  }
  async flush(): Promise<boolean> {
    return true;
  }
}

/**
 * The email queue from Redis to the provider, with the real worker on a real
 * BullMQ and an email service that sends nothing: what was queued before the
 * worker started is sent, what the worker cannot send ends as a kept failed
 * job, and a provider's refusal for rate spends no attempt.
 *
 * Regression: a job whose name the worker did not know was logged and
 * completed, so an email nobody sent looked sent and was gone in an hour.
 */
describe('email dispatch (integration)', () => {
  let connection: ConnectionOptions;
  let producer: Queue;
  let moduleRef: TestingModule | undefined;
  let reporter: RecordingReporter;

  beforeAll(async () => {
    await useTestRedis();
    connection = {
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      db: Number(process.env.REDIS_DB),
      password: process.env.REDIS_PASSWORD,
      maxRetriesPerRequest: null,
    };
    producer = new Queue(QUEUE_NAMES.EMAIL, { connection, defaultJobOptions: EMAIL_JOB_OPTIONS });
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
    await producer.obliterate({ force: true });
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await producer?.close();
  });

  /** Starts the worker as Nest builds it, limiter included, over `email`. */
  async function startWorker(email: EmailServiceFake): Promise<void> {
    reporter = new RecordingReporter();
    moduleRef = await Test.createTestingModule({
      imports: [
        ClockModule,
        DiscoveryModule,
        BullModule.forRoot({ connection }),
        BullModule.registerQueue({
          name: QUEUE_NAMES.EMAIL,
          defaultJobOptions: EMAIL_JOB_OPTIONS,
        }),
      ],
      providers: [
        EmailProcessor,
        EmailJobMapper,
        JobFailureReportingAdapter,
        { provide: ErrorReporter, useValue: reporter },
        { provide: EmailService, useValue: email },
        {
          provide: I18nService,
          useValue: new I18nService({
            bundles: { en, es },
            defaultLocale: 'en',
            defaultTimeZone: 'UTC',
          }),
        },
        {
          provide: LOCALE_RESOLVER,
          useValue: localeResolverFake({
            resolveForRecipient: async () => ({ locale: 'es', timeZone: 'UTC' }),
            resolveForEmailRecipient: async () => ({ locale: 'en', timeZone: 'UTC' }),
          }),
        },
      ],
    }).compile();
    await moduleRef.init();
    await moduleRef.get<Queue>(getQueueToken(QUEUE_NAMES.EMAIL)).waitUntilReady();
  }

  const settled = (count: number) =>
    vi.waitFor(
      async () => {
        const { completed, failed } = await producer.getJobCounts('completed', 'failed');
        expect(completed + failed).toBe(count);
      },
      { timeout: 10_000, interval: 20 },
    );

  it('sends every kind of job that was already queued, once and through its own template', async () => {
    const sent: string[] = [];
    const record = (method: string) => async (to: string, params: { locale: string }) => {
      sent.push(`${method} ${to} ${params.locale}`);
    };
    await producer.addBulk(QUEUED.map(({ name, data }) => ({ name, data })));

    await startWorker(
      emailServiceFake({
        sendPasswordReset: record('sendPasswordReset'),
        sendEmailVerification: record('sendEmailVerification'),
        sendWelcome: record('sendWelcome'),
        sendInvitation: record('sendInvitation'),
        sendAction: record('sendAction'),
      }),
    );
    await settled(QUEUED.length);

    expect(await producer.getFailedCount()).toBe(0);
    expect(sent.sort()).toEqual(
      QUEUED.map(({ by, name }) => `${by} ${TO} ${name === 'invitation' ? 'en' : 'es'}`).sort(),
    );
  });

  it.each([
    {
      what: 'a name no email has',
      name: 'magic-link',
      data: { to: TO, url: URL },
      reason: 'Email job refused: unknown job name',
    },
    {
      what: 'a name every object inherits',
      name: 'constructor',
      data: { to: TO, url: URL },
      reason: 'Email job refused: unknown job name',
    },
    {
      what: 'a payload with a missing and a mistyped field',
      name: 'invitation',
      data: { to: TO, organizationName: 'Private Org', inviterName: 7, role: 'member' },
      reason: 'Email job refused: invalid inviterName, url',
    },
    {
      what: 'a payload whose nested field is missing',
      name: 'host-network-changed',
      data: { ...QUEUED[5].data, toNetwork: { city: 'Private City' } },
      reason: 'Email job refused: invalid toNetwork.ip',
    },
    {
      what: 'a payload that is no object',
      name: 'welcome',
      data: null,
      reason: 'Email job refused: invalid payload',
    },
  ])('keeps $what as a failed job that says why and sends nothing', async (refused) => {
    const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // Answers nothing, so any send at all throws a different reason.
    await startWorker(emailServiceFake());
    const { id } = await producer.add(refused.name, refused.data, FAST_RETRY);
    await settled(1);

    const [job] = await producer.getFailed();
    expect(job).toMatchObject({
      id,
      name: refused.name,
      data: refused.data,
      failedReason: refused.reason,
      // The queue's own retries: a newer replica may know a job this one does not.
      attemptsMade: EMAIL_JOB_OPTIONS.attempts,
      opts: { removeOnFail: EMAIL_JOB_OPTIONS.removeOnFail },
    });

    // Told once, when it failed for good, and by field name alone.
    await vi.waitFor(() => expect(reporter.reports).toHaveLength(1));
    expect(errors).toHaveBeenCalledTimes(1);
    const evidence = JSON.stringify([
      job.failedReason,
      job.stacktrace,
      errors.mock.calls,
      reporter.reports.map(({ error, context }) => [String(error), context]),
    ]);
    for (const secret of [TO, 'secret-token', 'Private Org', 'Private City']) {
      expect(evidence).not.toContain(secret);
    }
  });

  it('sends the next email after a refused one', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const email = emailServiceFake({ sendWelcome: async () => undefined });
    await producer.add('magic-link', { to: TO }, FAST_RETRY);
    await producer.add('welcome', { to: TO, name: 'Ana' });

    await startWorker(email);
    await settled(2);

    expect((await producer.getCompleted()).map((job) => job.name)).toEqual(['welcome']);
    expect((await producer.getFailed()).map((job) => job.name)).toEqual(['magic-link']);
  });

  it('waits out a provider’s rate limit without spending an attempt, then sends', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const sendWelcome = vi
      .fn<EmailService['sendWelcome']>()
      .mockRejectedValueOnce(
        new EmailRateLimitedError('slow down', Time.now().add(Duration.seconds(1)).toDate()),
      )
      .mockResolvedValue(undefined);
    await startWorker(emailServiceFake({ sendWelcome }));

    // One attempt: a refusal that counted as a failure would end the job.
    await producer.add('welcome', { to: TO, name: 'Ana' }, { attempts: 1 });
    await settled(1);

    expect(await producer.getFailedCount()).toBe(0);
    expect(sendWelcome).toHaveBeenCalledTimes(2);
  });

  it('retries a failed send on the queue’s attempts, then sends', async () => {
    const sendWelcome = vi
      .fn<EmailService['sendWelcome']>()
      .mockRejectedValueOnce(new Error('SMTP down'))
      .mockResolvedValue(undefined);
    await startWorker(emailServiceFake({ sendWelcome }));

    await producer.add('welcome', { to: TO, name: 'Ana' }, FAST_RETRY);
    await settled(1);

    const [job] = await producer.getCompleted();
    expect(job).toMatchObject({ name: 'welcome', attemptsMade: 2 });
    expect(sendWelcome).toHaveBeenCalledTimes(2);
    expect(reporter.reports).toEqual([]);
  });
});
