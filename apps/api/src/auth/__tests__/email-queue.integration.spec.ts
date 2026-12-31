import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EmailService } from '@oppenheimer/backend-email';
import { QUEUE_NAMES, type UserId } from '@oppenheimer/shared';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import type { StartedTestContainer } from 'testcontainers';
import { DataSource } from 'typeorm';
import { usePrivateRedis, useTestDatabase } from '../../__tests__/integration-services';
import {
  type EmailServiceFake,
  emailServiceFake,
} from '../../__tests__/platform-fakes.spec-support';
import { EMAIL_JOB_OPTIONS } from '../../config/queue-options.config';
import { credentialFlows } from './credential-flows.spec-support';

/**
 * Better Auth's email queue over the life of a process, on a real Redis: loading
 * the auth config connects to nothing, the first emails open one connection
 * between them, each flow queues the payload the worker reads, and `app.close()`
 * leaves no connection behind. The tests are the steps of one life, in order.
 *
 * Regression: the queue was built when its module loaded, so importing anything
 * that reached the auth config connected to Redis, and nothing in the
 * application closed it.
 *
 * A server of the file's own, because connections are counted server-wide.
 */
describe('the Better Auth email queue (integration)', () => {
  let container: StartedTestContainer;
  let observer: Redis;
  /** Looks at the queue from outside. Its connection is `observer`'s. */
  let outside: Queue;
  let app: INestApplication | undefined;
  let baseUrl: string;
  let email: EmailServiceFake;

  beforeAll(async () => {
    await useTestDatabase();
    container = await usePrivateRedis();
    process.env.BETTER_AUTH_SECRET = 'integration-test-secret-value-32-chars';
    process.env.EMAIL_PROVIDER = 'nodemailer';
    process.env.SMTP_HOST = '127.0.0.1';

    observer = new Redis(container.getMappedPort(6379), container.getHost(), {
      maxRetriesPerRequest: null,
    });
    outside = new Queue(QUEUE_NAMES.EMAIL, { connection: observer });
    // Held back from the application's own worker, so what was queued can be read.
    await outside.pause();
  }, 180000);

  afterAll(async () => {
    await app?.close();
    await outside?.close();
    observer?.disconnect();
    await container?.stop();
  });

  /** Connections to this Redis other than the observer's. */
  async function connections(): Promise<number> {
    const clients = String(await observer.client('LIST'));
    return clients.trim().split('\n').length - 1;
  }

  /** The connection count once it has held still, so one being opened is counted. */
  async function settledConnections(): Promise<number> {
    let last = -1;
    await vi.waitFor(
      async () => {
        const previous = last;
        last = await connections();
        expect(last).toBe(previous);
      },
      { timeout: 10_000, interval: 250 },
    );
    return last;
  }

  const running = () => {
    if (!app) throw new Error('The application is not running');
    return { app, baseUrl, dataSource: app.get(DataSource) };
  };
  const flows = credentialFlows(running);

  /** Sign-up provisions it from a hook nobody awaits, so it may land after the answer. */
  async function personalWorkspaceOf(userId: UserId): Promise<{ id: string; name: string }> {
    return vi.waitFor(async () => {
      const [row]: { id: string; name: string }[] = await running().dataSource.query(
        `SELECT o."id", o."name" FROM "organization" o
           JOIN "member" m ON m."organizationId" = o."id"
           JOIN "user_role" r ON r."organizationId" = o."id" AND r."userId" = m."userId"
          WHERE m."userId" = $1`,
        [userId],
      );
      expect(row).toBeDefined();
      return row;
    }, 10_000);
  }

  const queued = async () =>
    (await outside.getJobs(['wait', 'paused'], 0, -1, true)).map(({ name, data, opts }) => ({
      name,
      data,
      opts: { attempts: opts.attempts, backoff: opts.backoff },
    }));

  const { attempts, backoff } = EMAIL_JOB_OPTIONS;
  const opts = { attempts, backoff };

  it('opens no connection when the auth config is imported', async () => {
    await import('../infrastructure/better-auth.config');

    expect(await settledConnections()).toBe(0);
  });

  it('opens one connection between the first emails of concurrent sign-ups', async () => {
    email = emailServiceFake({
      sendWelcome: async () => undefined,
      sendEmailVerification: async () => undefined,
      sendPasswordReset: async () => undefined,
      sendInvitation: async () => undefined,
    });
    const { AppModule } = await import('../../app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue(email)
      .compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    const { VersioningType } = await import('@nestjs/common');
    const { SanitizePipe } = await import('@oppenheimer/backend-core');
    const { ZodValidationPipe } = await import('nestjs-zod');
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new SanitizePipe(), new ZodValidationPipe());
    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    const idleConnections = await settledConnections();

    await Promise.all(
      ['ana', 'ben', 'cleo', 'dan'].map((name) => flows.signUp(`${name}@example.com`)),
    );
    await vi.waitFor(async () => expect(await queued()).toHaveLength(8), 10_000);

    expect(await settledConnections()).toBe(idleConnections + 1);
  }, 180000);

  it('queues sign-up, reset and invitation with the payload the worker reads', async () => {
    await outside.drain();
    const owner = await flows.signUp('owner@example.com');
    const organization = await personalWorkspaceOf(owner.id);
    const invited = await flows.call(`/api/v1/organizations/${organization.id}/invitations`, {
      method: 'POST',
      token: owner.sessionToken,
      body: { email: 'guest@example.com', role: 'member' },
    });
    expect(invited.status, JSON.stringify(invited.body)).toBe(201);
    // Last: a reset ends the session the invitation was sent with.
    await flows.resetPassword(owner);
    await vi.waitFor(async () => expect(await queued()).toHaveLength(4), 10_000);

    const jobs = await queued();
    const recipient = { to: 'owner@example.com', userId: owner.id };
    expect(jobs).toHaveLength(4);
    expect(jobs).toEqual(
      expect.arrayContaining([
        { name: 'welcome', opts, data: { ...recipient, name: 'Integration Owner' } },
        {
          name: 'email-verification',
          opts,
          data: { ...recipient, url: expect.stringContaining('/api/auth/verify-email?token=') },
        },
        {
          name: 'password-reset',
          opts,
          data: { ...recipient, url: expect.stringContaining('/api/auth/reset-password/') },
        },
        {
          name: 'invitation',
          opts,
          data: {
            to: 'guest@example.com',
            organizationName: organization.name,
            inviterName: 'Integration Owner',
            role: 'member',
            organizationId: organization.id,
            url: expect.stringContaining('http'),
          },
        },
      ]),
    );

    await outside.resume();
    await vi.waitFor(async () => {
      expect(await outside.getJobCounts('completed', 'failed')).toEqual({
        completed: 4,
        failed: 0,
      });
    }, 10_000);
    for (const send of [
      email.sendWelcome,
      email.sendEmailVerification,
      email.sendPasswordReset,
      email.sendInvitation,
    ]) {
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it('leaves no connection open once the application closes', async () => {
    await app?.close();
    app = undefined;

    expect(await settledConnections()).toBe(0);
  });
});
