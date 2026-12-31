/**
 * The Bull Board dashboard's mount: every registered queue on it, the
 * router at the adapter's own base path, and the Basic-auth gate with its
 * per-address failure limit in front of it. A regression here is a board
 * that leaves queues out, a page that 404s on its assets, or a dashboard open to guessing.
 */
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  Clock,
  ClockModule,
  Duration,
  FakeClock,
  systemClock,
  Time,
} from '@oppenheimer/backend-core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { Queue } from 'bullmq';
import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { redisFake } from '../../__tests__/store-fakes.spec-support';
import { ProfileModule } from '../../profile/profile.module';
import { EmailProcessor } from '../infrastructure/email.processor';
import { QueueModule } from '../queue.module';

const createBullBoard = vi.fn();
const setBasePath = vi.fn();
const getRouter = vi.fn(() => 'the-router');
const BullMQAdapterCtor = vi.fn();

vi.mock('@bull-board/api', () => ({
  createBullBoard: (options: unknown) => createBullBoard(options),
}));

vi.mock('@bull-board/api/bullMQAdapter', () => ({
  BullMQAdapter: class {
    constructor(readonly queue: unknown) {
      BullMQAdapterCtor(queue);
    }
  },
}));

vi.mock('@bull-board/express', () => ({
  ExpressAdapter: class {
    setBasePath = setBasePath;
    getRouter = getRouter;
  },
}));

const { BULL_BOARD_MIN_PASSWORD_LENGTH, setupBullBoard } = await import(
  '../infrastructure/bull-board.util'
);

/** A client that never dials: BullMQ connects as it builds a queue, `lazyConnect` or not. */
const redis = { connection: redisFake(), skipVersionCheck: true };

/** An application with the `webhook` and `email` queues registered, over an Express that mounts nothing. */
async function app(clock: Clock = systemClock) {
  const queues = ['webhook', 'email'].map((name) => new Queue(name, redis));
  const moduleRef = await Test.createTestingModule({
    imports: [DiscoveryModule],
    providers: [
      ...queues.map((queue) => ({ provide: getQueueToken(queue.name), useValue: queue })),
      { provide: Clock, useValue: clock },
    ],
  }).compile();
  return { ...applicationOf(moduleRef), queues };
}

function applicationOf(moduleRef: TestingModule) {
  const server = express();
  const instance = moduleRef.createNestApplication(new ExpressAdapter(server));
  const use = vi.fn();
  Object.assign(server, { use });
  return { instance, use };
}

/** `ProfileModule` configures the ORM, which cannot boot here. */
@Module({})
class ProfileStubModule {}

describe('setupBullBoard', () => {
  const auth = { username: 'operator', password: 'correct horse battery staple' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the queues the application registered, by name', async () => {
    const { instance, queues } = await app();
    const [webhook, email] = queues;

    setupBullBoard(instance, { auth });

    expect(BullMQAdapterCtor.mock.calls).toEqual([[email], [webhook]]);
    const boarded = createBullBoard.mock.calls[0]?.[0].queues as { queue: unknown }[];
    expect(boarded.map((adapter) => adapter.queue)).toEqual([email, webhook]);
  });

  // Regression: a list kept by hand in `main.ts` showed 10 of the 20 queues.
  it('shows every queue of the API', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ClockModule, BullModule.forRoot(redis), QueueModule],
    })
      .overrideModule(ProfileModule)
      .useModule(ProfileStubModule)
      .overrideProvider(EmailProcessor)
      .useValue({})
      .compile();

    setupBullBoard(applicationOf(moduleRef).instance, { auth });

    const shown = BullMQAdapterCtor.mock.calls.map(([queue]) => (queue as Queue).name);
    expect(shown).toEqual(Object.values(QUEUE_NAMES).sort());
  });

  it('mounts the router at the same base path the adapter was given', async () => {
    // The adapter builds its own asset and API URLs from the base path. Mounting
    // elsewhere produces a page that loads and then 404s on everything it needs.
    const { instance, use } = await app();

    setupBullBoard(instance, { basePath: '/ops/queues', auth });

    expect(setBasePath).toHaveBeenCalledWith('/ops/queues');
    expect(use).toHaveBeenCalledWith('/ops/queues', expect.any(Function), 'the-router');
  });

  it('defaults the base path to /admin/queues', async () => {
    const { instance, use } = await app();

    setupBullBoard(instance, { auth });

    expect(setBasePath).toHaveBeenCalledWith('/admin/queues');
    expect(use).toHaveBeenCalledWith('/admin/queues', expect.any(Function), 'the-router');
  });

  it('does not mount the dashboard when credentials are omitted', async () => {
    const { instance, use } = await app();

    expect(setupBullBoard(instance)).toBe(false);
    expect(createBullBoard).not.toHaveBeenCalled();
    expect(use).not.toHaveBeenCalled();
  });

  it('guards the dashboard with HTTP Basic authentication', async () => {
    const { instance, use } = await app();
    setupBullBoard(instance, { auth });
    const middleware = use.mock.calls[0]?.[1] as (
      request: { headers: { authorization?: string } },
      response: {
        setHeader: ReturnType<typeof vi.fn>;
        status: ReturnType<typeof vi.fn>;
        send: ReturnType<typeof vi.fn>;
      },
      next: ReturnType<typeof vi.fn>,
    ) => void;
    const next = vi.fn();
    const send = vi.fn();
    const status = vi.fn(() => ({ send }));
    const setHeader = vi.fn();

    middleware({ headers: {} }, { setHeader, status, send }, next);

    expect(setHeader).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Basic realm="Bull Board", charset="UTF-8"',
    );
    expect(status).toHaveBeenCalledWith(401);
    expect(send).toHaveBeenCalledWith('Authentication required.');
    expect(next).not.toHaveBeenCalled();
  });

  it('allows valid HTTP Basic credentials, including colons in the password', async () => {
    const { instance, use } = await app();
    setupBullBoard(instance, {
      auth: { username: 'operator', password: 'part-one-long:two' },
    });
    const middleware = use.mock.calls[0]?.[1] as (
      request: { headers: { authorization?: string } },
      response: unknown,
      next: ReturnType<typeof vi.fn>,
    ) => void;
    const next = vi.fn();
    const response = {
      setHeader: vi.fn(),
      status: vi.fn(() => ({ send: vi.fn() })),
      send: vi.fn(),
    };
    const encoded = Buffer.from('operator:part-one-long:two').toString('base64');

    middleware({ headers: { authorization: `Basic ${encoded}` } }, response, next);

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).not.toHaveBeenCalled();
  });

  it('refuses to mount behind a password short enough to guess', async () => {
    const { instance, use } = await app();

    expect(
      setupBullBoard(instance, {
        auth: { username: 'operator', password: 'x'.repeat(BULL_BOARD_MIN_PASSWORD_LENGTH - 1) },
      }),
    ).toBe(false);
    expect(use).not.toHaveBeenCalled();
    expect(
      setupBullBoard(instance, {
        auth: { username: 'operator', password: 'x'.repeat(BULL_BOARD_MIN_PASSWORD_LENGTH) },
      }),
    ).toBe(true);
  });

  describe('failed sign-in limit', () => {
    type Middleware = (
      request: { ip?: string; headers: { authorization?: string } },
      response: Reply,
      next: () => void,
    ) => void;

    interface Reply {
      statusCode?: number;
      headers: Record<string, string>;
      setHeader(name: string, value: string): void;
      status(code: number): { send(body: string): void };
    }

    function reply(): Reply {
      const r: Reply = {
        headers: {},
        setHeader(name, value) {
          r.headers[name] = value;
        },
        status(code) {
          r.statusCode = code;
          return { send: () => {} };
        },
      };
      return r;
    }

    async function mounted({
      clock,
      ...options
    }: {
      maxTrackedClients?: number;
      failureWindowMs?: number;
      clock?: Clock;
    } = {}): Promise<Middleware> {
      const { instance, use } = await app(clock);
      setupBullBoard(instance, { auth, ...options });
      return use.mock.calls[0]?.[1] as Middleware;
    }

    const basic = (user: string, pass: string) =>
      `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

    function attempt(middleware: Middleware, ip: string, pass = 'wrong password, sorry') {
      const response = reply();
      const next = vi.fn();
      middleware({ ip, headers: { authorization: basic('operator', pass) } }, response, next);
      return { status: response.statusCode, headers: response.headers, next };
    }

    it('answers 429 with Retry-After from the eleventh failure, without checking the credentials', async () => {
      const middleware = await mounted();
      for (let i = 0; i < 10; i += 1) {
        expect(attempt(middleware, '203.0.113.7').status).toBe(401);
      }

      const limited = attempt(middleware, '203.0.113.7');
      expect(limited.status).toBe(429);
      expect(Number(limited.headers['Retry-After'])).toBeGreaterThan(0);
      // Regression: the right password is not even looked at past the limit.
      const right = attempt(middleware, '203.0.113.7', auth.password);
      expect(right.status).toBe(429);
      expect(right.next).not.toHaveBeenCalled();
    });

    it('limits one address, not everyone', async () => {
      const middleware = await mounted();
      for (let i = 0; i < 11; i += 1) attempt(middleware, '203.0.113.7');

      expect(attempt(middleware, '198.51.100.2').status).toBe(401);
      expect(attempt(middleware, '198.51.100.2', auth.password).next).toHaveBeenCalledOnce();
    });

    it('lets the address in again once the window has passed', async () => {
      const clock = new FakeClock(Time.fromDate(new Date('2027-01-01T12:00:00.000Z')));
      const middleware = await mounted({ clock });
      for (let i = 0; i < 11; i += 1) attempt(middleware, '203.0.113.7');
      expect(attempt(middleware, '203.0.113.7').headers['Retry-After']).toBe('900');

      clock.advance(Duration.milliseconds(Duration.minutes(15).toMilliseconds() - 1));
      const last = attempt(middleware, '203.0.113.7', auth.password);
      expect([last.status, last.headers['Retry-After']]).toEqual([429, '1']);

      clock.advance(Duration.milliseconds(1));

      expect(attempt(middleware, '203.0.113.7', auth.password).next).toHaveBeenCalledOnce();
    });

    it('counts over the window it is given', async () => {
      const middleware = await mounted({
        failureWindowMs: 60_000,
        clock: new FakeClock(Time.now()),
      });
      for (let i = 0; i < 10; i += 1) attempt(middleware, '203.0.113.7');

      expect(attempt(middleware, '203.0.113.7').headers['Retry-After']).toBe('60');
    });

    it('does not count a request that presents no credential', async () => {
      const middleware = await mounted();
      for (let i = 0; i < 20; i += 1) {
        const response = reply();
        middleware({ ip: '203.0.113.7', headers: {} }, response, vi.fn());
        expect(response.statusCode).toBe(401);
      }
      expect(attempt(middleware, '203.0.113.7', auth.password).next).toHaveBeenCalledOnce();
    });

    it('forgets the oldest address once it tracks as many as it may', async () => {
      const middleware = await mounted({ maxTrackedClients: 2 });
      for (let i = 0; i < 10; i += 1) attempt(middleware, '203.0.113.1');
      // Two more addresses: the first is dropped to make room, so its count is
      // gone rather than the map growing.
      attempt(middleware, '203.0.113.2');
      attempt(middleware, '203.0.113.3');

      expect(attempt(middleware, '203.0.113.1').status).toBe(401);
    });
  });
});
