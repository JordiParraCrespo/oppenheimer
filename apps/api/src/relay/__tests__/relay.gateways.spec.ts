import {
  defineAbilitiesFromPermissions,
  type HostId,
  type OrganizationId,
  type SessionId,
  type UserId,
} from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { flagEvaluatorFake } from '../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { repositoryAccessFake } from '../../github/__tests__/github-ports.spec-support';
import { activeOwner } from '../../hosts/__tests__/host-rows.spec-support';
import {
  hostAccessFake,
  hostAssertionFake,
  hostKeyFake,
} from '../../hosts/__tests__/hosts-ports.spec-support';
import {
  type SessionSpawnFake,
  sessionLookupFake,
  sessionSpawnFake,
} from '../../sessions/__tests__/sessions-ports.spec-support';
import {
  type SessionShareAdmissionFake,
  sessionShareAdmissionFake,
} from '../../sessions/modules/sharing/__tests__/sharing-ports.spec-support';
import 'reflect-metadata';
import { createServer, IncomingMessage, type Server } from 'node:http';
import { type AddressInfo, connect, Socket } from 'node:net';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import type { ScopeResolverPort } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, systemClock, Time } from '@oppenheimer/backend-core';
import {
  ATTACH_CLOSE_CODES,
  ATTACHMENT_CREDIT_WINDOW_BYTES,
  PROTOCOL_VERSION,
  RUNNER_LINK_CLOSE_CODES,
} from '@oppenheimer/shared/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { credentialOwnerFake } from '../../auth/__tests__/auth-ports.spec-support';
import type { AbilityPort } from '../../auth/application/ability.port';
import type { CredentialOwnerPort } from '../../auth/application/credential-owner.port';
import type { FlagEvaluatorPort } from '../../feature-flags/application/flag-evaluator.port';
import type { HostAccessPort } from '../../hosts/application/access/host-access.port';
import type { HostAssertionPort } from '../../hosts/application/credentials/host-assertion.port';
import type { DesktopTicket } from '../../hosts/application/desktop/desktop-ticket.port';
import type { HostPresencePort } from '../../hosts/application/presence/host-presence.port';
import type { HostRemoteControlPort } from '../../hosts/application/settings/host-remote-control.port';
import { HostErrors } from '../../hosts/domain/hosts.errors';
import { InProcessLinkReplies } from '../../links/infrastructure/in-process-link-replies.adapter';
import { InProcessLinkStreams } from '../../links/infrastructure/in-process-link-streams.adapter';
import { InProcessLinkRegistry } from '../../links/infrastructure/link-registry.adapter';
import type { WorkspaceLookupPort } from '../../organizations/application/workspace-lookup.port';
import type {
  RecordSessionEventsPort,
  RunnerEventBatch,
} from '../../sessions/application/runner-events/record-session-events.port';
import type { SessionReconciliationPort } from '../../sessions/application/runner-events/session-reconciliation.port';
import type {
  AttachTicket,
  SessionLookupPort,
} from '../../sessions/application/session-lookup.port';
import { SessionErrors } from '../../sessions/domain/sessions.errors';
import { BotHomeLinkProcessor } from '../infrastructure/bot-home-link.processor';
import {
  BrowserAttachGateway,
  REAUTHORIZE_INTERVAL_MS,
} from '../infrastructure/browser-attach.gateway';
import { CredentialsProcessor } from '../infrastructure/credentials.processor';
import { DesktopAttachGateway } from '../infrastructure/desktop-attach.gateway';
import { RelayEventsProcessor } from '../infrastructure/relay-events.processor';
import { RelayUpgradeGateway } from '../infrastructure/relay-upgrade.gateway';
import {
  APPEND_QUEUE_LIMITS,
  LINK_PING_INTERVAL_MS,
  RunnerLinkGateway,
} from '../infrastructure/runner-link.gateway';
import { SessionSpawnProcessor } from '../infrastructure/session-spawn.processor';
import { TelegramLinkProcessor } from '../infrastructure/telegram-link.processor';
import { WhatsappLinkProcessor } from '../infrastructure/whatsapp-link.processor';
import {
  type Held,
  held,
  openSocketFake,
  readByServer,
  settled,
} from './relay-sockets.spec-support';

/** The owner's remote control switch, sent at each hello; nothing here reads what it sends. */
const remoteControl: HostRemoteControlPort = {
  sendToHost: async () => {},
  sendToOwner: async () => {},
};

/**
 * The two sockets, end to end, minus Postgres and Redis: a runner that dials
 * with a bearer the hosts port accepts, says hello and gets a welcome; a
 * browser that redeems a ticket and is attached on that runner's link; PTY
 * bytes one way and keystrokes the other; and every way in that is refused.
 *
 * This is the coverage the HTTP surface gets from `route-policy-coverage`:
 * a socket with no credential must be closed before any frame is handled.
 */

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const SESSION = testId<SessionId>('c9b5d3e1-2f30-4b4c-9d5e-6f708192a3b4');
const ORG = testId<OrganizationId>('b8a4c2d0-1e2f-4a3b-8c4d-5e6f7a8b9c0d');
const INPUT_STREAM = '0b3f8d52-6c1e-4f7a-9a55-2d8e4c7b1f60';
const USER = testId<UserId>('a7a3b1cf-0d1e-4f2a-9b3c-4d5e6f7a8b9c');
const FINGERPRINT = 'f'.repeat(64);

const hostFacts = {
  platform: 'macos',
  arch: 'arm64',
  hostname: 'mbp',
  user: 'jordi',
  home: '/Users/jordi',
  root: false,
  tools: [],
  workspacePath: '/Users/jordi/oppenheimer-ai/workspaces',
  diskFreeBytes: 1_000_000,
  runnerVersion: '0.4.1',
};

function hello(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    type: 'hello',
    runnerVersion: '0.4.1',
    protocol: { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION },
    runId: 'run-1',
    host: hostFacts,
    sessions: [],
    ...overrides,
  });
}

interface Harness {
  server: Server;
  spawnPort: SessionSpawnFake;
  /** Holds the `valid.slow` bearer's verification until the test releases it. */
  slowAssertion: Held<void>;
  origin: string;
  tickets: Map<string, AttachTicket | DesktopTicket>;
  presence: HostPresencePort;
  reconciliation: SessionReconciliationPort;
  events: RecordSessionEventsPort;
  lookup: SessionLookupPort;
  shares: SessionShareAdmissionFake;
  workspaces: WorkspaceLookupPort;
  scopes: ScopeResolverPort;
  hostAccess: HostAccessPort;
  owners: CredentialOwnerPort;
  abilities: AbilityPort;
  flags: FlagEvaluatorPort;
  registry: InProcessLinkRegistry;
  replies: InProcessLinkReplies;
  browsers: BrowserAttachGateway;
  runners: RunnerLinkGateway;
  close(): Promise<void>;
}

async function harness(options: { fingerprint?: string | null } = {}): Promise<Harness> {
  Logger.overrideLogger(false);
  const slowAssertion = held<void>(undefined);
  const assertions: HostAssertionPort = {
    recognises: (bearer) => bearer.startsWith('valid.'),
    verify: async (bearer) => {
      if (bearer === 'valid.host')
        return {
          hostId: HOST,
          expiresAt: Time.now().add(Duration.minutes(1)).toDate(),
          unpaired: false,
        };
      if (bearer === 'valid.unpaired')
        return {
          hostId: HOST,
          expiresAt: Time.now().add(Duration.minutes(1)).toDate(),
          unpaired: true,
        };
      if (bearer === 'valid.slow') {
        await slowAssertion.answer();
        return {
          hostId: HOST,
          expiresAt: Time.now().add(Duration.minutes(1)).toDate(),
          unpaired: false,
        };
      }
      // The store behind the replay guard is down: a fault, not a verdict.
      if (bearer === 'valid.outage') throw new Error('connect ECONNREFUSED 127.0.0.1:6379');
      throw new AppError(HostErrors.ASSERTION_REJECTED);
    },
  };
  const presence: HostPresencePort = {
    observe: vi.fn().mockResolvedValue('recorded'),
    connectedFrom: vi.fn().mockResolvedValue(undefined),
  };
  const events: RecordSessionEventsPort = {
    record: vi.fn(async (batch: RunnerEventBatch) => ({
      batchId: batch.batchId,
      accepted: batch.events.map((event) => event.idempotencyKey),
      rejected: [],
    })),
  };
  const shares = sessionShareAdmissionFake({ shareAdmits: async () => false });
  const lookup: SessionLookupPort = {
    findAttachTarget: vi.fn(async (id) =>
      id === SESSION ? { id, organizationId: ORG, hostId: HOST, state: 'live' as const } : null,
    ),
    findCredentialTarget: vi.fn().mockResolvedValue(null),
  };
  const tickets = new Map<string, AttachTicket | DesktopTicket>();
  const cache = memoryCacheFake();
  cache.take.mockImplementation(async (key) => {
    const value = tickets.get(key);
    tickets.delete(key);
    return value;
  });
  const workspaces: WorkspaceLookupPort = {
    slugOf: vi.fn().mockResolvedValue('jordi'),
    isMember: vi.fn().mockResolvedValue(true),
    ownedBy: vi.fn().mockResolvedValue([]),
    ownedOnlyBy: vi.fn().mockResolvedValue([]),
    ownerOf: vi.fn().mockResolvedValue(null),
  };
  const config = new ConfigService({
    'hosts.signingKeyFingerprint':
      options.fingerprint === undefined ? FINGERPRINT : options.fingerprint,
    'app.frontendUrl': 'http://localhost:3000',
    'app.trustProxy': 0,
    'relay.iceServers': ['stun:stun.example.com:3478'],
  });

  const registry = new InProcessLinkRegistry(new FakeClock(Time.fromEpochMilliseconds(0)));
  const reconciliation: SessionReconciliationPort = {
    reconcile: vi
      .fn()
      .mockResolvedValue({ redispatched: [], stopped: [], reclosed: [], restopped: [] }),
    settleStops: vi.fn().mockResolvedValue(undefined),
  };
  const scopes: ScopeResolverPort = {
    resolve: vi.fn(async ({ userId, organizationId }) => ({
      userId,
      organizationId,
      teamIds: [],
      grants: new Map(),
      bypass: false,
    })),
  };
  const hostAccess = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
  const owners: CredentialOwnerPort = {
    findActiveOwner: vi.fn().mockResolvedValue({ id: USER }),
    requireActiveOwner: vi.fn().mockResolvedValue({ id: USER }),
  };
  // The workspace owner's rule, as the seeded `owner` role grants it.
  const abilities: AbilityPort = {
    forRequest: vi.fn(async () =>
      defineAbilitiesFromPermissions([
        { action: 'manage', subject: 'Session', conditions: { organizationId: ORG } },
      ]),
    ),
    permissionsForUser: vi.fn(),
  };
  // `terminal_direct_path` off unless a test turns it on.
  const flags = flagEvaluatorFake({ isEnabled: vi.fn().mockReturnValue(false) });
  const processor = new RelayEventsProcessor(
    events,
    presence,
    reconciliation,
    remoteControl,
    systemClock,
  );
  const credentials = new CredentialsProcessor(
    lookup,
    repositoryAccessFake(),
    hostKeyFake({ publicKeyOf: vi.fn().mockResolvedValue(null) }),
    owners,
  );
  const spawnPort = sessionSpawnFake();
  const spawns = new SessionSpawnProcessor(spawnPort);
  const replies = new InProcessLinkReplies();
  const runners = new RunnerLinkGateway(
    assertions,
    registry,
    processor,
    credentials,
    spawns,
    config,
    replies,
    new WhatsappLinkProcessor(commandBusFake()),
    new TelegramLinkProcessor(commandBusFake()),
    new InProcessLinkStreams(),
    new BotHomeLinkProcessor(commandBusFake()),
    systemClock,
  );
  const browsers = new BrowserAttachGateway(
    cache,
    shares,
    lookup,
    registry,
    workspaces,
    config,
    scopes,
    hostAccess,
    owners,
    abilities,
    flags,
  );
  const desktops = new DesktopAttachGateway(
    cache,
    registry,
    workspaces,
    config,
    scopes,
    hostAccess,
    owners,
    flags,
  );
  const server = createServer((_request, response) => response.writeHead(404).end());
  const upgrade = new RelayUpgradeGateway(new HttpAdapterHost(), runners, browsers, desktops);
  upgrade.mount(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    server,
    spawnPort,
    slowAssertion,
    origin: `http://127.0.0.1:${port}`,
    tickets,
    presence,
    reconciliation,
    events,
    lookup,
    shares,
    workspaces,
    scopes,
    hostAccess,
    owners,
    abilities,
    flags,
    registry,
    replies,
    browsers,
    runners,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** The TCP socket each client was upgraded on (`rawSocket`). */
const rawSockets = new WeakMap<WebSocket, Socket>();

function ws(
  origin: string,
  path: string,
  options: ConstructorParameters<typeof WebSocket>[2] = {},
  protocols?: string[],
) {
  const socket = new WebSocket(`${origin.replace('http', 'ws')}${path}`, protocols, options);
  socket.once('upgrade', (response) => rawSockets.set(socket, response.socket));
  return socket;
}

function opened(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
}

function closed(socket: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => {
    socket.once('close', (code, reason) => resolve({ code, reason: reason.toString() }));
  });
}

function refused(socket: WebSocket): Promise<number> {
  return new Promise((resolve) => {
    socket.once('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0));
  });
}

function nextMessage(socket: WebSocket): Promise<{ text?: unknown; bytes?: Buffer }> {
  return new Promise((resolve) => {
    socket.once('message', (data, isBinary) => {
      const buffer = data as Buffer;
      resolve(isBinary ? { bytes: buffer } : { text: JSON.parse(buffer.toString()) });
    });
  });
}

async function runnerUp(h: Harness, overrides: Record<string, unknown> = {}): Promise<WebSocket> {
  const runner = ws(h.origin, '/api/v1/relay/runner', {
    headers: { authorization: 'Bearer valid.host' },
  });
  await opened(runner);
  runner.send(hello(overrides));
  const welcome = await nextMessage(runner);
  expect(welcome.text).toMatchObject({
    type: 'welcome',
    hostId: HOST,
    keyFingerprint: FINGERPRINT,
  });
  return runner;
}

/** A text frame with no mask: a protocol violation from a client (RFC 6455 §5.1). */
const UNMASKED_FRAME = Buffer.from([0x81, 0x01, 0x41]);

/**
 * A masked text frame whose one byte, 0xFF, is never valid UTF-8 (RFC 6455
 * §8.1). The zero mask leaves the payload as written.
 */
const INVALID_UTF8_FRAME = Buffer.from([0x81, 0x81, 0x00, 0x00, 0x00, 0x00, 0xff]);

/** The TCP socket under a client, to write what `ws` itself would never send. */
function rawSocket(socket: WebSocket): Socket {
  const raw = rawSockets.get(socket);
  if (!raw) throw new Error('rawSocket was asked for a client that has not been upgraded');
  return raw;
}

/** The server is still up: a fresh ticket attaches on a live runner. */
async function stillServing(): Promise<void> {
  const runner = await runnerUp(h);
  sockets.push(runner);
  const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
  sockets.push(browser);
  await opened(browser);
  browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
  expect((await nextMessage(runner)).text).toMatchObject({ type: 'session.attach' });
}

function issueTicket(h: Harness, window = 0): string {
  const ticket = `t-${Math.random().toString(36).slice(2)}`;
  h.tickets.set(`attach:${ticket}`, {
    sessionId: SESSION,
    organizationId: ORG,
    window,
    userId: USER,
  });
  return ticket;
}

let h: Harness;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  h = await harness();
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  vi.restoreAllMocks();
  await h.close();
});

describe('runner link', () => {
  it('refuses an upgrade without a boot assertion before any frame is handled', async () => {
    const runner = ws(h.origin, '/api/v1/relay/runner');
    sockets.push(runner);
    runner.on('error', () => {});
    await expect(refused(runner)).resolves.toBe(401);
    expect(h.registry.find(HOST)).toBeUndefined();
  });

  it('refuses every upgrade while the control plane has no signing key', async () => {
    await h.close();
    h = await harness({ fingerprint: null });
    const runner = ws(h.origin, '/api/v1/relay/runner', {
      headers: { authorization: 'Bearer valid.host' },
    });
    sockets.push(runner);
    runner.on('error', () => {});
    await expect(refused(runner)).resolves.toBe(503);
  });

  it('refuses an assertion the hosts module rejects', async () => {
    const runner = ws(h.origin, '/api/v1/relay/runner', {
      headers: { authorization: 'Bearer valid.forged' },
    });
    sockets.push(runner);
    runner.on('error', () => {});
    await expect(refused(runner)).resolves.toBe(401);
  });

  it('answers 503, not 401, when the assertion cannot be verified for want of a store', async () => {
    // A 401 tells the runner its key is refused; a 503 is a redial on its ladder.
    const runner = ws(h.origin, '/api/v1/relay/runner', {
      headers: { authorization: 'Bearer valid.outage' },
    });
    sockets.push(runner);
    runner.on('error', () => {});
    await expect(refused(runner)).resolves.toBe(503);
    expect(h.registry.find(HOST)).toBeUndefined();
  });

  it('refuses an unpaired host with 410 before the upgrade, so it stops dialling', async () => {
    const runner = ws(h.origin, '/api/v1/relay/runner', {
      headers: { authorization: 'Bearer valid.unpaired' },
    });
    sockets.push(runner);
    runner.on('error', () => {});
    const response = new Promise<{ status?: number; refusal?: string | string[] }>((resolve) => {
      runner.once('unexpected-response', (_request, res) =>
        resolve({ status: res.statusCode, refusal: res.headers['x-oppenheimer-refusal'] }),
      );
    });
    // The header is what tells the runner this is the control plane's verdict,
    // not a proxy's 410, and so a reason to stop dialling for good.
    await expect(response).resolves.toEqual({ status: 410, refusal: 'host-unpaired' });
    expect(h.registry.find(HOST)).toBeUndefined();
    expect(h.reconciliation.reconcile).not.toHaveBeenCalled();
  });

  it('closes the link with 4410 when a heartbeat finds the host unpaired', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    vi.mocked(h.presence.observe).mockResolvedValueOnce('unpaired');
    const gone = closed(runner);
    runner.send(
      JSON.stringify({
        type: 'heartbeat',
        sentAt: new Date().toISOString(),
        channel: 'stable',
        host: hostFacts,
        load: { loadAverage1m: 0 },
        sessions: [],
      }),
    );
    await expect(gone).resolves.toMatchObject({ code: RUNNER_LINK_CLOSE_CODES.UNPAIRED });
  });

  it("closes, but not as unpaired, when a heartbeat finds the host's owner may not act", async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    vi.mocked(h.presence.observe).mockResolvedValueOnce('owner_refused');
    const gone = closed(runner);
    runner.send(
      JSON.stringify({
        type: 'heartbeat',
        sentAt: new Date().toISOString(),
        channel: 'stable',
        host: hostFacts,
        load: { loadAverage1m: 0 },
        sessions: [],
      }),
    );
    await expect(gone).resolves.toMatchObject({ code: 1008 });
  });

  it('welcomes a runner after hello, records its presence, and registers the link', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    expect(h.registry.find(HOST)?.runId).toBe('run-1');
    expect(h.presence.observe).toHaveBeenCalledWith(
      HOST,
      expect.objectContaining({
        facts: expect.objectContaining({ hostname: 'mbp' }),
        // The hello is when the link opened.
        connectedAt: expect.any(Date),
      }),
    );
    // And the network it came from is dated by the same instant.
    const [, { connectedAt }] = vi.mocked(h.presence.observe).mock.calls[0];
    expect(h.presence.connectedFrom).toHaveBeenCalledWith(HOST, expect.any(String), connectedAt);
  });

  it('links a runner that names capabilities this control plane has never heard of, keeping the known ones', async () => {
    // A rollback, or a runner released before its control plane: an unknown
    // capability must never cost the host its link.
    const runner = await runnerUp(h, {
      capabilities: ['session.image', 'session.from-the-future', 'session.files'],
    });
    sockets.push(runner);
    expect(h.registry.find(HOST)?.capabilities).toEqual(['session.image', 'session.files']);
  });

  it('tells a runner newer than this control plane to wait, not to update', async () => {
    const runner = ws(h.origin, '/api/v1/relay/runner', {
      headers: { authorization: 'Bearer valid.host' },
    });
    sockets.push(runner);
    await opened(runner);
    const gone = closed(runner);
    const hint = nextMessage(runner);
    runner.send(hello({ protocol: { min: PROTOCOL_VERSION + 4, max: PROTOCOL_VERSION + 5 } }));
    expect((await hint).text).toMatchObject({ type: 'hint', kind: 'blocked' });
    await expect(gone).resolves.toMatchObject({ code: 4426 });
    expect(h.registry.find(HOST)).toBeUndefined();
  });

  it('closes a socket whose first frame is not hello', async () => {
    const runner = ws(h.origin, '/api/v1/relay/runner', {
      headers: { authorization: 'Bearer valid.host' },
    });
    sockets.push(runner);
    await opened(runner);
    runner.send(JSON.stringify({ type: 'heartbeat' }));
    await expect(closed(runner)).resolves.toMatchObject({ code: 4400 });
  });

  it('acks an event batch by key through the sessions door', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    runner.send(
      JSON.stringify({
        type: 'events.append',
        batchId: 'b1',
        sessionId: SESSION,
        events: [
          {
            idempotencyKey: 'run-1:1',
            kind: 'session.started',
            payload: '{}',
            occurredAt: new Date().toISOString(),
          },
        ],
      }),
    );
    const ack = await nextMessage(runner);
    expect(ack.text).toEqual({ type: 'events.ack', batchId: 'b1', accepted: ['run-1:1'] });
    expect(h.events.record).toHaveBeenCalledWith(
      expect.objectContaining({ hostId: HOST, sessionId: SESSION }),
    );
  });

  it('applies the batches queued behind one for the same session as one append, in arrival order, acked per batch', async () => {
    const first = held<void>(undefined);
    vi.mocked(h.events.record).mockImplementation(async (batch: RunnerEventBatch) => {
      if (batch.batchId === 'b1') await first.answer();
      return {
        batchId: batch.batchId,
        accepted: batch.events
          .map((event) => event.idempotencyKey)
          .filter((key) => key !== 'run-1:3'),
        rejected: [{ idempotencyKey: 'run-1:3', reason: 'payload is over 8192 bytes' }],
      };
    });
    const runner = await runnerUp(h);
    sockets.push(runner);
    const acks: unknown[] = [];
    runner.on('message', (data) => acks.push(JSON.parse(String(data))));
    for (const [batchId, n] of [
      ['b1', 1],
      ['b2', 2],
      ['b3', 3],
      ['b4', 4],
    ] as const) {
      runner.send(
        JSON.stringify({
          type: 'events.append',
          batchId,
          sessionId: SESSION,
          events: [
            {
              idempotencyKey: `run-1:${n}`,
              kind: 'agent.observed',
              payload: '{}',
              occurredAt: new Date().toISOString(),
            },
          ],
        }),
      );
    }
    // b2–b4 arrive while b1 is still being written.
    await first.entered;
    await readByServer(runner);
    first.release();
    await vi.waitFor(() => expect(acks).toHaveLength(4));
    expect(
      vi
        .mocked(h.events.record)
        .mock.calls.map(([batch]) => batch.events.map((event) => event.idempotencyKey)),
    ).toEqual([['run-1:1'], ['run-1:2', 'run-1:3', 'run-1:4']]);
    expect(acks).toEqual([
      { type: 'events.ack', batchId: 'b1', accepted: ['run-1:1'] },
      { type: 'events.ack', batchId: 'b2', accepted: ['run-1:2'] },
      {
        type: 'events.ack',
        batchId: 'b3',
        accepted: [],
        rejected: [{ idempotencyKey: 'run-1:3', reason: 'payload is over 8192 bytes' }],
      },
      { type: 'events.ack', batchId: 'b4', accepted: ['run-1:4'] },
    ]);
  });

  it('refuses a frame over the cap with 1009 while reading it, not after buffering it', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const gone = closed(runner);
    runner.send(JSON.stringify({ type: 'heartbeat', padding: 'x'.repeat(600 * 1024) }));
    await expect(gone).resolves.toMatchObject({ code: 1009 });
    await vi.waitFor(() => expect(h.registry.find(HOST)).toBeUndefined());
  });

  describe('when the log cannot keep up', () => {
    /** The socket the gateway drives, so the test can hold the database and the clock. */
    type FakeSocket = ReturnType<typeof openSocketFake>;

    const gates: (() => void)[] = [];

    async function linkUp(): Promise<FakeSocket> {
      const events: RecordSessionEventsPort = {
        // The database is slow: nothing is answered until the test says so.
        record: vi.fn(async (batch: RunnerEventBatch) => {
          await new Promise<void>((resolve) => gates.push(resolve));
          return {
            batchId: batch.batchId,
            accepted: batch.events.map((event) => event.idempotencyKey),
            rejected: [],
          };
        }),
      };
      const processor = new RelayEventsProcessor(
        events,
        h.presence,
        h.reconciliation,
        remoteControl,
        systemClock,
      );
      const gateway = new RunnerLinkGateway(
        hostAssertionFake({
          recognises: () => true,
          verify: async () => ({ hostId: HOST, expiresAt: new Date(), unpaired: false }),
        }),
        new InProcessLinkRegistry(new FakeClock(Time.fromEpochMilliseconds(0))),
        processor,
        new CredentialsProcessor(
          sessionLookupFake(),
          repositoryAccessFake(),
          hostKeyFake(),
          credentialOwnerFake(),
        ),
        new SessionSpawnProcessor(sessionSpawnFake()),
        new ConfigService({ 'hosts.signingKeyFingerprint': FINGERPRINT, 'app.trustProxy': 0 }),
        new InProcessLinkReplies(),
        new WhatsappLinkProcessor(commandBusFake()),
        new TelegramLinkProcessor(commandBusFake()),
        new InProcessLinkStreams(),
        new BotHomeLinkProcessor(commandBusFake()),
        systemClock,
      );
      const socket = openSocketFake();
      const dial = new IncomingMessage(new Socket());
      dial.headers.authorization = 'Bearer valid.host';
      // The handshake is `ws`'s own; the gateway is handed this socket instead of its result.
      const handshake = vi
        .spyOn(WebSocketServer.prototype, 'handleUpgrade')
        .mockImplementationOnce((request, _socket, _head, accept) => accept(socket, request));
      await gateway.handleUpgrade(dial, dial.socket, Buffer.alloc(0));
      handshake.mockRestore();
      socket.emit('message', Buffer.from(hello()), false);
      await settled();
      expect(socket.send).toHaveBeenCalledWith(expect.stringContaining('"type":"welcome"'));
      return socket;
    }

    /** `count` batches, each for its own session so none coalesce. */
    function flood(socket: FakeSocket, count: number, from = 0): void {
      for (let n = from; n < from + count; n += 1) {
        socket.emit(
          'message',
          Buffer.from(
            JSON.stringify({
              type: 'events.append',
              batchId: `b${n}`,
              sessionId: `c9b5d3e1-2f30-4b4c-9d5e-${String(n).padStart(12, '0')}`,
              events: [
                {
                  idempotencyKey: `run-1:${n}`,
                  kind: 'agent.observed',
                  payload: '{}',
                  occurredAt: new Date().toISOString(),
                },
              ],
            }),
          ),
          false,
        );
      }
    }

    afterEach(() => {
      gates.splice(0);
      vi.useRealTimers();
    });

    it('pauses the socket at the high-water mark and reads again at the low one', async () => {
      const socket = await linkUp();
      // One in flight, `pauseAt - 1` waiting: still reading.
      flood(socket, APPEND_QUEUE_LIMITS.pauseAt);
      expect(socket.pause).not.toHaveBeenCalled();
      flood(socket, 1, APPEND_QUEUE_LIMITS.pauseAt);
      expect(socket.pause).toHaveBeenCalledTimes(1);

      // One append in flight at a time: answer each as it arrives.
      await vi.waitFor(
        () => {
          for (const release of gates.splice(0)) release();
          expect(socket.resume).toHaveBeenCalledTimes(1);
        },
        { timeout: 5_000, interval: 1 },
      );
      expect(socket.close).not.toHaveBeenCalled();
    });

    it('does not terminate a paused link for a missed pong, and closes it with 1013 after the maximum pause', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
      const socket = await linkUp();
      // The keepalive pings; its pong is not read before the socket pauses.
      vi.advanceTimersByTime(LINK_PING_INTERVAL_MS);
      expect(socket.ping).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(LINK_PING_INTERVAL_MS - APPEND_QUEUE_LIMITS.maxPauseMs + 1_000);
      flood(socket, APPEND_QUEUE_LIMITS.pauseAt + 1);
      expect(socket.pause).toHaveBeenCalledTimes(1);

      // The next beat finds no pong, and must not take that as a dead link.
      vi.advanceTimersByTime(APPEND_QUEUE_LIMITS.maxPauseMs - 1_000);
      expect(socket.terminate).not.toHaveBeenCalled();
      expect(socket.close).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1_000);
      expect(socket.terminate).not.toHaveBeenCalled();
      // Read again first, so the close handshake can finish.
      expect(socket.resume).toHaveBeenCalled();
      expect(socket.close).toHaveBeenCalledWith(1013, 'append queue overloaded; try again later');
    });
  });

  describe('the round trip a host row shows', () => {
    const NOW = Date.parse('2026-12-23T12:00:00.000Z');
    let monotonic: number;

    beforeEach(() => {
      monotonic = 0;
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
      vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    /** A linked runner on a socket the test answers for. */
    async function linkUp() {
      const socket = openSocketFake();
      const dial = new IncomingMessage(new Socket());
      dial.headers.authorization = 'Bearer valid.host';
      vi.spyOn(WebSocketServer.prototype, 'handleUpgrade').mockImplementationOnce(
        (request, _socket, _head, accept) => accept(socket, request),
      );
      await h.runners.handleUpgrade(dial, dial.socket, Buffer.alloc(0));
      socket.emit('message', Buffer.from(hello()), false);
      await settled();
      return { socket, roundTrip: () => h.registry.find(HOST)?.roundTripMillis };
    }

    // What breaks this: a round trip read off the wall clock. A clock set back
    // between ping and pong gives a negative one, which the presence row's
    // check refuses, and the heartbeat it rides on with it.
    it.each([
      ['set back an hour', Duration.hours(-1)],
      ['set on an hour', Duration.hours(1)],
    ])('is what passed when the clock is %s before the pong', async (_, step) => {
      const { socket, roundTrip } = await linkUp();
      monotonic = 90_000;
      vi.advanceTimersByTime(LINK_PING_INTERVAL_MS);
      expect(socket.ping).toHaveBeenCalledTimes(1);
      monotonic += 41;
      vi.setSystemTime(Time.now().add(step).toDate());
      socket.emit('pong');
      expect(roundTrip()).toBe(41);
      socket.emit('close', 1000, Buffer.alloc(0));
    });

    // What breaks this: a ping sent as the timer reads zero taken for none
    // sent, or a fraction handed to an integer column.
    it('counts from a ping sent at zero, in whole milliseconds', async () => {
      const { socket, roundTrip } = await linkUp();
      vi.advanceTimersByTime(LINK_PING_INTERVAL_MS);
      monotonic = 40.5;
      socket.emit('pong');
      expect(roundTrip()).toBe(41);
      socket.emit('close', 1000, Buffer.alloc(0));
    });

    it('is unknown until a ping of the relay’s own is answered', async () => {
      const { socket, roundTrip } = await linkUp();
      monotonic = 500;
      socket.emit('pong');
      expect(roundTrip()).toBeNull();
      socket.emit('close', 1000, Buffer.alloc(0));
    });
  });

  it('records a refused session.create as the session failing, with the runner’s code and detail', async () => {
    // #56: a create the runner cannot make used to vanish, leaving the row
    // `starting` and the console spinning.
    const runner = await runnerUp(h);
    sockets.push(runner);
    const commandId = 'c0ffee00-0000-4000-8000-000000000001';
    h.registry.find(HOST)?.send({
      type: 'session.create',
      commandId,
      sessionId: SESSION,
      organizationSlug: 'jordi',
      workspaceId: ORG,
      sessionSlug: 'swift-wren-7gyezw',
      agent: 'claude-code',
      launch: { permission: 'ask' },
      branch: 'oppenheimer/xrp/swift-wren-7gyezw',
      checkouts: [],
      cwdCheckoutId: null,
    });
    await nextMessage(runner);
    runner.send(
      JSON.stringify({
        type: 'command.failed',
        commandId,
        code: 'SESS_002',
        detail: 'this runner makes sessions with exactly one checkout; the frame carried 2',
      }),
    );
    await vi.waitFor(() =>
      expect(h.events.record).toHaveBeenCalledWith(
        expect.objectContaining({
          hostId: HOST,
          sessionId: SESSION,
          events: [
            expect.objectContaining({
              idempotencyKey: `refused-${commandId}:1`,
              kind: 'session.failed',
              occurredAt: expect.stringMatching(/^\d{4}-.*Z$/),
            }),
          ],
        }),
      ),
    );
    const recorded = vi.mocked(h.events.record).mock.calls.at(-1)?.[0];
    expect(JSON.parse(recorded?.events[0].payload ?? '{}')).toEqual({
      command: 'session.create',
      code: 'SESS_002',
      detail: 'this runner makes sessions with exactly one checkout; the frame carried 2',
    });
  });

  it('records any other refused session command as command.failed on its session', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const commandId = 'c0ffee00-0000-4000-8000-000000000002';
    h.registry.find(HOST)?.send({ type: 'session.stop', commandId, sessionId: SESSION });
    await nextMessage(runner);
    runner.send(JSON.stringify({ type: 'command.failed', commandId, code: 'SESS_001' }));
    await vi.waitFor(() =>
      expect(h.events.record).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: SESSION,
          events: [expect.objectContaining({ kind: 'command.failed' })],
        }),
      ),
    );
  });

  it('hands a listing and a refusal to the request waiting on them, before any other routing', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const listedId = 'c0ffee00-0000-4000-8000-000000000010';
    const refusedId = 'c0ffee00-0000-4000-8000-000000000011';
    const listed = h.replies.expect(HOST, listedId, 5_000);
    const refused = h.replies.expect(HOST, refusedId, 5_000);

    runner.send(
      JSON.stringify({
        type: 'fs.listing',
        commandId: listedId,
        path: '/home/jordi',
        parent: '/home',
        home: '/home/jordi',
        entries: [{ name: 'code' }],
      }),
    );
    runner.send(JSON.stringify({ type: 'command.failed', commandId: refusedId, code: 'FS_003' }));

    await expect(listed.reply).resolves.toMatchObject({
      type: 'fs.listing',
      entries: [{ name: 'code' }],
    });
    await expect(refused.reply).resolves.toMatchObject({ type: 'command.failed', code: 'FS_003' });
    // The refusal was the waiter's: no session's log heard of it.
    expect(h.events.record).not.toHaveBeenCalledWith(
      expect.objectContaining({ events: [expect.objectContaining({ kind: 'command.failed' })] }),
    );
  });

  it('answers a session.spawn with the child the sessions module made, for the host that asked', async () => {
    h.spawnPort.spawn.mockResolvedValueOnce({
      sessionId: testId('c0ffee00-0000-4000-8000-000000000021'),
    });
    const runner = await runnerUp(h);
    sockets.push(runner);
    const ask = {
      type: 'session.spawn',
      requestId: 'c0ffee00-0000-4000-8000-000000000020',
      parentSessionId: SESSION,
      agent: 'claude-code',
      prompt: 'say hi',
      folder: '/home/jordi/work',
      outliveParent: false,
      quiet: false,
      keep: false,
    };

    runner.send(JSON.stringify(ask));

    await expect(nextMessage(runner)).resolves.toMatchObject({
      text: {
        type: 'session.spawned',
        requestId: ask.requestId,
        sessionId: 'c0ffee00-0000-4000-8000-000000000021',
      },
    });
    expect(h.spawnPort.spawn).toHaveBeenCalledWith(
      HOST,
      expect.objectContaining({ parentSessionId: SESSION }),
    );
  });

  it('answers a refused session.spawn as command.failed under the ask’s id, with the catalog code', async () => {
    h.spawnPort.spawn.mockRejectedValueOnce(new AppError(SessionErrors.TOO_MANY_CHILDREN));
    const runner = await runnerUp(h);
    sockets.push(runner);
    const requestId = 'c0ffee00-0000-4000-8000-000000000022';

    runner.send(
      JSON.stringify({
        type: 'session.spawn',
        requestId,
        parentSessionId: SESSION,
        agent: 'claude-code',
        prompt: 'say hi',
        folder: '/home/jordi/work',
        outliveParent: false,
        quiet: false,
        keep: false,
      }),
    );

    await expect(nextMessage(runner)).resolves.toMatchObject({
      text: { type: 'command.failed', commandId: requestId, code: 'SESSIONS_066' },
    });
  });

  it('records nothing for a refusal of a command this link never sent', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    runner.send(
      JSON.stringify({
        type: 'command.failed',
        commandId: 'c0ffee00-0000-4000-8000-000000000003',
        code: 'SESS_001',
      }),
    );
    // A batch after it: by its ack, the refusal has long been handled.
    runner.send(
      JSON.stringify({
        type: 'events.append',
        batchId: 'b-after',
        sessionId: SESSION,
        events: [
          {
            idempotencyKey: 'run-1:1',
            kind: 'agent.observed',
            payload: '{}',
            occurredAt: new Date().toISOString(),
          },
        ],
      }),
    );
    await nextMessage(runner);
    expect(h.events.record).toHaveBeenCalledTimes(1);
    expect(vi.mocked(h.events.record).mock.calls[0][0].batchId).toBe('b-after');
  });

  it('closes the link with 1013 when the hello cannot be recorded, and never reconciles its snapshot twice', async () => {
    // A retry on the same link reused the hello's snapshot: a launch the failed
    // pass had sent could be running by then, absent from that snapshot, and
    // recorded stopped. The runner redials and its fresh hello is reconciled.
    vi.mocked(h.reconciliation.reconcile).mockRejectedValueOnce(new Error('deadlock detected'));
    const runner = await runnerUp(h);
    sockets.push(runner);
    await expect(closed(runner)).resolves.toMatchObject({ code: 1013 });
    expect(h.reconciliation.reconcile).toHaveBeenCalledTimes(1);
  });

  it('replaces an older link from the same host and unregisters it on close', async () => {
    const first = await runnerUp(h);
    sockets.push(first);
    const second = await runnerUp(h);
    sockets.push(second);
    await expect(closed(first)).resolves.toMatchObject({ code: 4409 });
    expect(h.registry.find(HOST)?.epoch).toBe(2);
    second.close();
    await closed(second);
    await vi.waitFor(() => expect(h.registry.find(HOST)).toBeUndefined());
  });

  it('survives a runner that resets its connection while its assertion is verified', async () => {
    const accepted = new Promise<Socket>((resolve) => h.server.once('connection', resolve));
    const raw = connect(Number(new URL(h.origin).port), '127.0.0.1');
    raw.on('error', () => {});
    await new Promise((resolve) => raw.once('connect', resolve));
    raw.write(
      'GET /api/v1/relay/runner HTTP/1.1\r\n' +
        'Host: 127.0.0.1\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
        'Sec-WebSocket-Version: 13\r\n' +
        'Authorization: Bearer valid.slow\r\n\r\n',
    );
    const serverSide = await accepted;
    await h.slowAssertion.entered;
    const reset = new Promise((resolve) => serverSide.once('close', resolve));
    raw.resetAndDestroy();
    await reset;
    // The verification answers for a socket that is already gone.
    h.slowAssertion.release();
    await settled();
    const runner = await runnerUp(h);
    sockets.push(runner);
    expect(h.registry.find(HOST)).toBeDefined();
  });

  it('refuses an upgrade whose request target is not a URL, rather than crashing', async () => {
    const raw = connect(Number(new URL(h.origin).port), '127.0.0.1');
    raw.on('error', () => {});
    await new Promise((resolve) => raw.once('connect', resolve));
    const answer = new Promise<string>((resolve) =>
      raw.once('data', (data) => resolve(String(data))),
    );
    raw.write(
      'GET http://[ HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
    );
    expect(await answer).toMatch(/^HTTP\/1\.1 404 /);
    const runner = await runnerUp(h);
    sockets.push(runner);
  });
});

describe('browser attach socket', () => {
  it('refuses a socket with no ticket', async () => {
    const browser = ws(h.origin, '/api/v1/relay/attach');
    sockets.push(browser);
    browser.on('error', () => {});
    await expect(refused(browser)).resolves.toBe(401);
  });

  it('closes a redeemed ticket on the socket with a reason the browser can classify', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const ticket = issueTicket(h);
    const first = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
    sockets.push(first);
    await opened(first);
    const second = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
    sockets.push(second);
    const gone = closed(second);
    const why = nextMessage(second);
    await opened(second);
    expect((await why).text).toEqual({ type: 'closed', reason: 'unauthorized' });
    await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.UNAUTHORIZED });
  });

  it('tells a stopped session apart from a resolved one', async () => {
    vi.mocked(h.lookup.findAttachTarget).mockResolvedValueOnce({
      id: SESSION,
      organizationId: ORG,
      hostId: HOST,
      state: 'stopped',
    });
    const stopped = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(stopped);
    const stoppedGone = closed(stopped);
    const stoppedWhy = nextMessage(stopped);
    await opened(stopped);
    expect((await stoppedWhy).text).toEqual({ type: 'closed', reason: 'stopped' });
    await expect(stoppedGone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.SESSION_STOPPED });

    vi.mocked(h.lookup.findAttachTarget).mockResolvedValueOnce({
      id: SESSION,
      organizationId: ORG,
      hostId: HOST,
      state: 'resolved',
    });
    const resolved = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(resolved);
    const resolvedGone = closed(resolved);
    const resolvedWhy = nextMessage(resolved);
    await opened(resolved);
    expect((await resolvedWhy).text).toEqual({ type: 'closed', reason: 'resolved' });
    await expect(resolvedGone).resolves.toMatchObject({
      code: ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE,
    });
  });

  it('closes on a person who left the workspace since the ticket was minted', async () => {
    vi.mocked(h.workspaces.isMember).mockResolvedValueOnce(false);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    const gone = closed(browser);
    const why = nextMessage(browser);
    await opened(browser);
    expect((await why).text).toEqual({ type: 'closed', reason: 'forbidden' });
    await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
    expect(h.workspaces.isMember).toHaveBeenCalledWith(ORG, USER);
  });

  // A preview ticket travels in a URL (the preview origin's `enter` link), so
  // it may be logged on the way; it buys a read of one port, never a shell.
  it('refuses a preview ticket instead of opening the session’s terminal on it', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const ticket = `p-${Math.random().toString(36).slice(2)}`;
    h.tickets.set(`attach:${ticket}`, {
      sessionId: SESSION,
      organizationId: ORG,
      window: 0,
      userId: USER,
      target: 'preview',
      port: 5173,
    });
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
    sockets.push(browser);
    const gone = closed(browser);
    const why = nextMessage(browser);
    const sentToRunner = vi.fn();
    runner.on('message', sentToRunner);
    await opened(browser);
    expect((await why).text).toEqual({ type: 'closed', reason: 'unauthorized' });
    await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.UNAUTHORIZED });
    expect(sentToRunner).not.toHaveBeenCalled();
  });

  it('refuses a browser from an origin the API does not serve', async () => {
    const browser = ws(
      h.origin,
      '/api/v1/relay/attach',
      { headers: { origin: 'https://evil.example' } },
      [issueTicket(h)],
    );
    sockets.push(browser);
    browser.on('error', () => {});
    await expect(refused(browser)).resolves.toBe(403);
  });

  it('tells a browser host_offline when the session host holds no link', async () => {
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    const gone = closed(browser);
    const hint = nextMessage(browser);
    await opened(browser);
    expect((await hint).text).toEqual({ type: 'hint', kind: 'host_offline' });
    await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.HOST_OFFLINE });
  });

  it('attaches with the browser viewport, streams bytes both ways, and detaches', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const browser = ws(
      h.origin,
      '/api/v1/relay/attach',
      { headers: { origin: 'http://localhost:3000' } },
      [issueTicket(h, 0)],
    );
    sockets.push(browser);
    await opened(browser);
    browser.send(JSON.stringify({ type: 'resize', cols: 120, rows: 40 }));

    const attach = await nextMessage(runner);
    expect(attach.text).toMatchObject({
      type: 'session.attach',
      sessionId: SESSION,
      window: 0,
      attachmentId: 1,
      cols: 120,
      rows: 40,
    });
    const attached = await nextMessage(browser);
    expect(attached.text).toEqual({ type: 'attached', window: 0 });

    // PTY output: a binary frame with the attachment id reaches the browser bare.
    const frame = Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from('$ claude\r\n')]);
    const output = nextMessage(browser);
    runner.send(frame, { binary: true });
    expect((await output).bytes?.toString()).toBe('$ claude\r\n');

    // Keystrokes: bare bytes from the browser become a binary frame on the link,
    // under this attachment's id — the same layout as the output, reversed.
    const input = nextMessage(runner);
    browser.send(Buffer.from('ls\r'), { binary: true });
    const typed = (await input).bytes as Buffer;
    expect([...typed.subarray(0, 4)]).toEqual([0, 0, 0, 1]);
    expect(typed.subarray(4).toString()).toBe('ls\r');

    // A later resize is per attachment.
    const resize = nextMessage(runner);
    browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
    expect((await resize).text).toMatchObject({
      type: 'session.resize',
      attachmentId: 1,
      cols: 80,
      rows: 24,
    });

    // Closing the tab frees the id and tells the runner.
    const detach = nextMessage(runner);
    browser.close();
    expect((await detach).text).toMatchObject({ type: 'session.detach', attachmentId: 1 });
    expect(h.registry.find(HOST)?.attachmentCount).toBe(0);
  });

  it('keeps a viewport the browser sent while its ticket was still being redeemed', async () => {
    // The browser says its size without waiting for redemption to finish.
    const membership = held(true);
    vi.mocked(h.workspaces.isMember).mockImplementationOnce(membership.answer);
    const runner = await runnerUp(h);
    sockets.push(runner);
    const browser = ws(
      h.origin,
      '/api/v1/relay/attach',
      { headers: { origin: 'http://localhost:3000' } },
      [issueTicket(h, 0)],
    );
    sockets.push(browser);
    await opened(browser);
    await membership.entered;
    const sentAt = performance.now();
    const attached = nextMessage(runner);
    browser.send(JSON.stringify({ type: 'resize', cols: 120, rows: 40 }));
    await readByServer(browser);
    membership.release();

    const attach = await attached;
    expect(attach.text).toMatchObject({ type: 'session.attach', cols: 120, rows: 40 });
    expect(performance.now() - sentAt).toBeLessThan(1_000);
  });

  it('opens no attachment for a browser that left while its ticket was redeemed', async () => {
    const membership = held(true);
    vi.mocked(h.workspaces.isMember).mockImplementationOnce(membership.answer);
    const runner = await runnerUp(h);
    sockets.push(runner);
    const heard: unknown[] = [];
    runner.on('message', (data) => heard.push(data));
    const browser = ws(
      h.origin,
      '/api/v1/relay/attach',
      { headers: { origin: 'http://localhost:3000' } },
      [issueTicket(h, 0)],
    );
    await opened(browser);
    await membership.entered;
    browser.send(JSON.stringify({ type: 'resize', cols: 120, rows: 40 }));
    const left = closed(browser);
    browser.close();
    // The close handshake finished, so the relay has seen the browser leave.
    await left;
    membership.release();
    await settled();

    // Its close fired before anything was listening for it, so an attachment
    // opened now would sit in the link's table for good.
    expect(h.registry.find(HOST)?.attachmentCount).toBe(0);
    expect(heard).toEqual([]);
  });

  it('drops a frame for an attachment that is not open', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    runner.send(Buffer.concat([Buffer.from([0, 0, 0, 9]), Buffer.from('x')]), { binary: true });
    // Nothing to assert but survival: the link is still registered afterwards.
    runner.send(
      JSON.stringify({
        type: 'heartbeat',
        sentAt: new Date().toISOString(),
        channel: 'stable',
        host: hostFacts,
        load: { loadAverage1m: 0 },
        sessions: [],
      }),
    );
    await vi.waitFor(() => expect(h.presence.observe).toHaveBeenCalledTimes(2));
    expect(h.registry.find(HOST)).toBeDefined();
  });

  it('relays a runner refusal to the browser that asked', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    await opened(browser);
    browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
    const attach = await nextMessage(runner);
    await nextMessage(browser); // attached
    const refusal = nextMessage(browser);
    runner.send(
      JSON.stringify({
        type: 'command.failed',
        commandId: (attach.text as { commandId: string }).commandId,
        code: 'SESS_003',
        detail: 'stopped',
      }),
    );
    expect((await refusal).text).toEqual({ type: 'refused', code: 'SESS_003', detail: 'stopped' });
    await expect(closed(browser)).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.REFUSED });
  });

  it('closes every attachment with host_offline when the link drops', async () => {
    const runner = await runnerUp(h);
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    await opened(browser);
    browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
    await nextMessage(browser); // attached
    const hint = nextMessage(browser);
    runner.terminate();
    expect((await hint).text).toEqual({ type: 'hint', kind: 'host_offline' });
    await expect(closed(browser)).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.LINK_LOST });
  });

  it('terminates an attach socket that stops answering pings, and detaches it', async () => {
    h.browsers.pingIntervalMs = 20;
    const runner = await runnerUp(h);
    sockets.push(runner);
    // A peer that went away without a close: nothing answers the relay's pings.
    const browser = ws(h.origin, '/api/v1/relay/attach', { autoPong: false }, [issueTicket(h)]);
    sockets.push(browser);
    await opened(browser);
    const attach = nextMessage(runner);
    browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
    await attach;
    const detach = nextMessage(runner);
    await expect(closed(browser)).resolves.toMatchObject({ code: 1006 });
    expect((await detach).text).toMatchObject({ type: 'session.detach', attachmentId: 1 });
  });

  it('keeps an attach socket that answers its pings', async () => {
    // Each ping after the first is sent only once the last one was answered,
    // so a third ping proves two rounds kept the socket. A fixed sleep with a
    // 20 ms interval lost the pong to a busy event loop under the full CI run.
    h.browsers.pingIntervalMs = 100;
    const runner = await runnerUp(h);
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    const pinged = new Promise<void>((resolve) => {
      let pings = 0;
      browser.on('ping', () => {
        pings += 1;
        if (pings === 3) resolve();
      });
    });
    await opened(browser);
    await pinged;
    expect(browser.readyState).toBe(WebSocket.OPEN);
  });

  describe('a browser flooding control frames', () => {
    async function attachedBrowser() {
      const runner = await runnerUp(h);
      sockets.push(runner);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
      sockets.push(browser);
      await opened(browser);
      const attach = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
      await attach;
      const received: { type: string; bytes?: number; cols?: number }[] = [];
      runner.on('message', (data, isBinary) => {
        if (!isBinary) received.push(JSON.parse(String(data)));
      });
      return { runner, browser, received };
    }

    it('reaches the link as a bounded number of frames, its credit summed and its last size kept', async () => {
      // Regression guard: every frame went to the link, which is closed at
      // 8 MiB buffered, taking every terminal on the host down with one tab.
      const { browser, received } = await attachedBrowser();
      for (let i = 0; i < 1_000; i++) {
        browser.send(JSON.stringify({ type: 'credit', bytes: 100 }));
        browser.send(JSON.stringify({ type: 'resize', cols: 81 + (i % 50), rows: 24 }));
      }
      browser.send(JSON.stringify({ type: 'resize', cols: 200, rows: 50 }));
      const credited = () =>
        received
          .filter((m) => m.type === 'attachment.credit')
          .reduce((n, m) => n + (m.bytes ?? 0), 0);
      await vi.waitFor(() => expect(credited()).toBe(100_000), { timeout: 3_000 });
      await vi.waitFor(() =>
        expect(received.filter((m) => m.type === 'session.resize').at(-1)).toMatchObject({
          cols: 200,
          rows: 50,
        }),
      );
      expect(received.filter((m) => m.type === 'attachment.credit').length).toBeLessThan(100);
      expect(received.filter((m) => m.type === 'session.resize').length).toBeLessThan(20);
    });

    it('clamps a credit no browser could owe', async () => {
      const { browser, received } = await attachedBrowser();
      browser.send(JSON.stringify({ type: 'credit', bytes: 2 ** 40 }));
      await vi.waitFor(() =>
        expect(received.find((m) => m.type === 'attachment.credit')).toMatchObject({
          bytes: 2 * ATTACHMENT_CREDIT_WINDOW_BYTES,
        }),
      );
    });
  });

  it('survives a frame over maxPayload while its ticket is judged', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const membership = held(true);
    vi.mocked(h.workspaces.isMember).mockImplementationOnce(membership.answer);
    const ticket = issueTicket(h);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
    sockets.push(browser);
    browser.on('error', () => {});
    const gone = closed(browser);
    await opened(browser);
    await membership.entered;
    browser.send(Buffer.alloc(65 * 1024));
    await expect(gone).resolves.toMatchObject({ code: 1009 });
    membership.release();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Ticket socket error', socket: 'attach' }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain(ticket);
    await stillServing();
  });

  it('survives an unmasked frame before the ticket resolves', async () => {
    const target = held({ id: SESSION, organizationId: ORG, hostId: HOST, state: 'live' as const });
    vi.mocked(h.lookup.findAttachTarget).mockImplementationOnce(target.answer);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    browser.on('error', () => {});
    const gone = closed(browser);
    await opened(browser);
    await target.entered;
    rawSocket(browser).write(UNMASKED_FRAME);
    await expect(gone).resolves.toMatchObject({ code: 1002 });
    target.release();
    await stillServing();
  });

  it('survives a text frame that is not UTF-8 while its ticket is judged', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const membership = held(true);
    vi.mocked(h.workspaces.isMember).mockImplementationOnce(membership.answer);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    browser.on('error', () => {});
    const gone = closed(browser);
    await opened(browser);
    await membership.entered;
    rawSocket(browser).write(INVALID_UTF8_FRAME);
    await expect(gone).resolves.toMatchObject({ code: 1007 });
    membership.release();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Ticket socket error', socket: 'attach' }),
    );
    await stillServing();
  });

  it('survives a bad frame after an unauthorized refusal', async () => {
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, ['not-a-ticket']);
    sockets.push(browser);
    browser.on('error', () => {});
    const gone = closed(browser);
    // Written from inside the listener, before the client answers the close.
    const why = new Promise<unknown>((resolve) =>
      browser.once('message', (data) => {
        rawSocket(browser).write(UNMASKED_FRAME);
        resolve(JSON.parse(String(data)));
      }),
    );
    await opened(browser);
    expect(await why).toEqual({ type: 'closed', reason: 'unauthorized' });
    await gone;
    await stillServing();
  });

  it('survives a bad frame after a host_offline hint', async () => {
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    browser.on('error', () => {});
    const gone = closed(browser);
    const hint = new Promise<unknown>((resolve) =>
      browser.once('message', (data) => {
        rawSocket(browser).write(UNMASKED_FRAME);
        resolve(JSON.parse(String(data)));
      }),
    );
    await opened(browser);
    expect(await hint).toEqual({ type: 'hint', kind: 'host_offline' });
    await gone;
    await stillServing();
  });

  it('closes with forbidden when the claimant can no longer use the host', async () => {
    // A grant revoked (or the host unpaired) between mint and redemption.
    vi.mocked(h.hostAccess.assertUsable).mockRejectedValueOnce(new AppError(HostErrors.NOT_FOUND));
    const runner = await runnerUp(h);
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    const gone = closed(browser);
    const why = nextMessage(browser);
    await opened(browser);

    expect((await why).text).toEqual({ type: 'closed', reason: 'forbidden' });
    await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
    expect(h.registry.find(HOST)?.attachmentCount).toBe(0);
    // Judged as the claimant, in the ticket's workspace, never as a platform admin.
    expect(h.scopes.resolve).toHaveBeenCalledWith({
      userId: USER,
      organizationId: ORG,
      isPlatformAdmin: false,
      hasFullAccess: false,
    });
    expect(h.hostAccess.assertUsable).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER }),
      HOST,
    );
  });

  it('closes with forbidden when the claimant may no longer act at all', async () => {
    vi.mocked(h.owners.findActiveOwner).mockResolvedValueOnce(null);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
    sockets.push(browser);
    const gone = closed(browser);
    const why = nextMessage(browser);
    await opened(browser);

    expect((await why).text).toEqual({ type: 'closed', reason: 'forbidden' });
    await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
    expect(h.owners.findActiveOwner).toHaveBeenCalledWith(USER);
  });

  describe('an open attachment', () => {
    // Real timers with a short interval: faking `setInterval` would fake the
    // runner link's keep-alive too, and the link would be lost first.
    const RECHECK_MS = 25;

    /** A browser attached on a live runner, re-checked every `RECHECK_MS`. */
    async function attachedBrowser() {
      h.browsers.reauthorizeIntervalMs = RECHECK_MS;
      const runner = await runnerUp(h);
      sockets.push(runner);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
      sockets.push(browser);
      await opened(browser);
      const attach = nextMessage(runner);
      const attached = nextMessage(browser);
      browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
      expect((await attach).text).toMatchObject({ type: 'session.attach' });
      expect((await attached).text).toEqual({ type: 'attached', window: 0 });
      return { runner, browser };
    }

    it('is dropped when a re-check finds the person left the workspace', async () => {
      const { runner, browser } = await attachedBrowser();
      vi.mocked(h.workspaces.isMember).mockResolvedValue(false);
      const gone = closed(browser);
      const why = nextMessage(browser);
      const detach = nextMessage(runner);

      expect((await why).text).toEqual({ type: 'closed', reason: 'forbidden' });
      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
      expect((await detach).text).toMatchObject({ type: 'session.detach', sessionId: SESSION });
      expect(h.registry.find(HOST)?.attachmentCount).toBe(0);
    });

    it('is dropped when a re-check finds the host out of reach', async () => {
      const { browser } = await attachedBrowser();
      vi.mocked(h.hostAccess.assertUsable).mockRejectedValue(new AppError(HostErrors.NOT_FOUND));
      const gone = closed(browser);

      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
    });

    it('is dropped with the stopped code when the session was stopped', async () => {
      const { browser } = await attachedBrowser();
      vi.mocked(h.lookup.findAttachTarget).mockResolvedValue({
        id: SESSION,
        organizationId: ORG,
        hostId: HOST,
        state: 'stopped',
      });
      const why = nextMessage(browser);
      const gone = closed(browser);

      expect((await why).text).toEqual({ type: 'closed', reason: 'stopped' });
      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.SESSION_STOPPED });
    });

    it('is kept when a re-check throws, and checked again on the next tick', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const { browser } = await attachedBrowser();
      // Every re-check throws for now: a store that is down.
      vi.mocked(h.lookup.findAttachTarget).mockRejectedValue(new Error('db blip'));

      const kept = () =>
        warn.mock.calls.filter(
          ([entry]) =>
            (entry as { message?: string }).message ===
            'could not re-check an open attachment; keeping it',
        ).length;
      await vi.waitFor(() => expect(kept()).toBeGreaterThanOrEqual(2));
      expect(browser.readyState).toBe(WebSocket.OPEN);
      expect(h.registry.find(HOST)?.attachmentCount).toBe(1);

      // The outage passes, the grant does not come back: the next tick ends it.
      const gone = closed(browser);
      vi.mocked(h.hostAccess.assertUsable).mockRejectedValue(new AppError(HostErrors.NOT_FOUND));
      vi.mocked(h.lookup.findAttachTarget).mockResolvedValue({
        id: SESSION,
        organizationId: ORG,
        hostId: HOST,
        state: 'live',
      });
      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
    });

    it('stops re-checking once the browser leaves', async () => {
      // Only intervals are faked, and the clock moves a few re-checks at most:
      // the link's keep-alive is minutes away, and no socket waits on a timeout.
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
        const { browser } = await attachedBrowser();
        const judged = () => vi.mocked(h.lookup.findAttachTarget).mock.calls.length;
        const attachedAt = judged();
        await vi.advanceTimersByTimeAsync(RECHECK_MS);
        // The faked clock is what drives the re-check.
        expect(judged()).toBe(attachedAt + 1);

        const left = closed(browser);
        browser.close();
        await left;
        await vi.waitFor(() => expect(h.registry.find(HOST)?.attachmentCount).toBe(0));
        const leftAt = judged();

        await vi.advanceTimersByTimeAsync(RECHECK_MS * 4);

        expect(judged()).toBe(leftAt);
      } finally {
        vi.useRealTimers();
      }
    });

    it('is re-checked only every REAUTHORIZE_INTERVAL_MS by default', () => {
      expect(REAUTHORIZE_INTERVAL_MS).toBe(60_000);
      expect(
        new BrowserAttachGateway(
          memoryCacheFake(),
          h.shares,
          h.lookup,
          h.registry,
          h.workspaces,
          new ConfigService({}),
          h.scopes,
          h.hostAccess,
          h.owners,
          h.abilities,
          h.flags,
        ).reauthorizeIntervalMs,
      ).toBe(REAUTHORIZE_INTERVAL_MS);
    });
  });

  describe('the direct path', () => {
    /** A runner that answers offers and proves itself on every channel. */
    const DIRECT = ['attachment.direct', 'attachment.direct.proof'];
    const OFFER = 'v=0\r\no=- 1 0 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';

    async function attached(capabilities: string[], ticket = issueTicket(h)) {
      const runner = await runnerUp(h, { capabilities });
      sockets.push(runner);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
      sockets.push(browser);
      await opened(browser);
      const attach = nextMessage(runner);
      const told = nextMessage(browser);
      browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
      await attach;
      return { runner, browser, attached: (await told).text };
    }

    it('offers it to a person the flag is on for, on a runner that can answer, with the ICE servers', async () => {
      vi.mocked(h.flags.isEnabled).mockReturnValue(true);
      const { attached: told } = await attached(DIRECT);
      expect(told).toEqual({
        type: 'attached',
        window: 0,
        direct: { iceServers: ['stun:stun.example.com:3478'], hostId: HOST },
      });
      expect(h.flags.isEnabled).toHaveBeenCalledWith('terminal_direct_path', {
        userId: USER,
        organizationId: ORG,
      });
    });

    it('does not offer it on a runner that cannot answer or cannot prove itself, or while the flag is off', async () => {
      vi.mocked(h.flags.isEnabled).mockReturnValue(true);
      expect((await attached([])).attached).toEqual({ type: 'attached', window: 0 });
      // A runner from before the host proof: the console would refuse its
      // channel, so it is never invited.
      expect((await attached(['attachment.direct'])).attached).toEqual({
        type: 'attached',
        window: 0,
      });
      vi.mocked(h.flags.isEnabled).mockReturnValue(false);
      expect((await attached(DIRECT)).attached).toEqual({
        type: 'attached',
        window: 0,
      });
    });

    it('relays the offer, the answer and both offsets between browser and runner', async () => {
      vi.mocked(h.flags.isEnabled).mockReturnValue(true);
      const { runner, browser } = await attached(DIRECT);

      const offer = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'direct.offer', sdp: OFFER }));
      expect((await offer).text).toEqual({
        type: 'attachment.direct.offer',
        attachmentId: 1,
        sdp: OFFER,
        iceServers: ['stun:stun.example.com:3478'],
      });

      const answer = nextMessage(browser);
      runner.send(
        JSON.stringify({ type: 'attachment.direct.answer', attachmentId: 1, sdp: 'answer' }),
      );
      expect((await answer).text).toEqual({ type: 'direct.answer', sdp: 'answer' });

      // The runner's output offset reaches the browser; the browser's input
      // offset reaches the runner.
      const output = nextMessage(browser);
      runner.send(JSON.stringify({ type: 'attachment.path', attachmentId: 1, offset: 4096 }));
      expect((await output).text).toEqual({ type: 'direct.path', offset: 4096 });
      const input = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'direct.path', offset: 12 }));
      expect((await input).text).toEqual({ type: 'attachment.path', attachmentId: 1, offset: 12 });
    });

    it('tells the browser when the runner refuses, and the attachment stays on the relay', async () => {
      vi.mocked(h.flags.isEnabled).mockReturnValue(true);
      const { runner, browser } = await attached(DIRECT);
      const offer = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'direct.offer', sdp: OFFER }));
      await offer;
      const refusal = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.direct.refused',
          attachmentId: 1,
          reason: 'too many direct peers on this host',
        }),
      );
      expect((await refusal).text).toEqual({
        type: 'direct.unavailable',
        reason: 'too many direct peers on this host',
      });
      const output = nextMessage(browser);
      runner.send(Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from('still here')]), {
        binary: true,
      });
      expect((await output).bytes?.toString()).toBe('still here');
    });

    it('never forwards an offer it did not invite, or a second one', async () => {
      // The flag is off: the browser was not told it could offer.
      const { runner, browser } = await attached(DIRECT);
      const refusal = nextMessage(browser);
      browser.send(JSON.stringify({ type: 'direct.offer', sdp: OFFER }));
      expect((await refusal).text).toMatchObject({ type: 'direct.unavailable' });
      // Nor its offset: the runner has no channel to wait on. The resize sent
      // after it is the next thing the runner hears.
      const next = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'direct.path', offset: 3 }));
      browser.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
      expect((await next).text).toMatchObject({ type: 'session.resize' });

      vi.mocked(h.flags.isEnabled).mockReturnValue(true);
      const invited = await attached(DIRECT);
      const first = nextMessage(invited.runner);
      invited.browser.send(JSON.stringify({ type: 'direct.offer', sdp: OFFER }));
      expect((await first).text).toMatchObject({ type: 'attachment.direct.offer' });
      const second = nextMessage(invited.browser);
      invited.browser.send(JSON.stringify({ type: 'direct.offer', sdp: OFFER }));
      expect((await second).text).toMatchObject({ type: 'direct.unavailable' });
    });
  });

  describe('the chat view (0.7)', () => {
    async function attached(
      capabilities = ['attachment.chat'],
      says: { chatTail?: boolean; chatImages?: boolean } = {},
    ) {
      const runner = await runnerUp(h, { capabilities });
      sockets.push(runner);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [issueTicket(h)]);
      sockets.push(browser);
      await opened(browser);
      const attach = nextMessage(runner);
      const told = nextMessage(browser);
      browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24, ...says }));
      const sent = (await attach).text;
      await told;
      return { runner, browser, sent };
    }

    const entry = '{"type":"user","message":{"role":"user","content":"fix it"}}';

    it("relays a runner's transcript entries as they came to a person the flag is on for", async () => {
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser } = await attached();

      const chat = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.chat',
          attachmentId: 1,
          reset: true,
          history: 'end',
          entries: [entry],
          commands: [{ name: 'recap', kind: 'skill', description: 'Close the task' }],
        }),
      );
      // `history` too: without it the console guesses where a long history ends;
      // `commands` too: without it the composer's `/` menu has no project skills.
      expect((await chat).text).toEqual({
        type: 'chat',
        reset: true,
        history: 'end',
        entries: [entry],
        commands: [{ name: 'recap', kind: 'skill', description: 'Close the task' }],
      });

      // An attachment that is not open has nobody to read it.
      const next = nextMessage(browser);
      runner.send(JSON.stringify({ type: 'attachment.chat', attachmentId: 9, entries: [entry] }));
      runner.send(JSON.stringify({ type: 'attachment.chat', attachmentId: 1, entries: [] }));
      expect((await next).text).toEqual({ type: 'chat', entries: [] });
    });

    it("relays where a tail starts and an older page's batches, so the console can ask for more", async () => {
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser, sent } = await attached(
        ['attachment.chat', 'attachment.chat.older'],
        { chatTail: true },
      );
      // The browser can ask for older turns and the runner answer them.
      expect(sent).toMatchObject({ type: 'session.attach', chatTail: true });

      const tail = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.chat',
          attachmentId: 1,
          reset: true,
          history: 'end',
          before: 4096,
          entries: [entry],
        }),
      );
      expect((await tail).text).toEqual({
        type: 'chat',
        reset: true,
        history: 'end',
        before: 4096,
        entries: [entry],
      });

      // The reader nears the top: the runner is asked for the turns before it.
      const asked = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'chat.older', before: 4096 }));
      expect((await asked).text).toEqual({
        type: 'attachment.chat.older',
        attachmentId: 1,
        before: 4096,
      });

      const page = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.chat',
          attachmentId: 1,
          older: 'end',
          before: 0,
          entries: [entry],
        }),
      );
      expect((await page).text).toEqual({
        type: 'chat',
        older: 'end',
        before: 0,
        entries: [entry],
      });
    });

    it('lets the whole history come to a browser that cannot ask for older turns', async () => {
      // What breaks this: a runner newer than the console cutting the
      // conversation to its tail for a reader with no way to scroll back.
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { sent } = await attached(['attachment.chat', 'attachment.chat.older']);
      expect(sent).not.toHaveProperty('chatTail');
    });

    it('never asks a runner that does not send its conversation tail first', async () => {
      // What breaks this: a message the runner does not know, sent to one
      // that predates it, or a tail asked of it.
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser, sent } = await attached(['attachment.chat'], { chatTail: true });
      expect(sent).not.toHaveProperty('chatTail');
      const next = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'chat.older', before: 4096 }));
      browser.close();
      expect((await next).text).toMatchObject({ type: 'session.detach' });
    });

    const IMAGES = ['attachment.chat', 'attachment.chat.image'];
    const ref = { at: 4096, index: 1, agentId: 'a1' };

    it('relays an image the chat asks for, and its preview or its absence back', async () => {
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser, sent } = await attached(IMAGES, { chatImages: true });
      expect(sent).toMatchObject({ type: 'session.attach', chatImages: true });

      const asked = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'chat.image', ...ref }));
      expect((await asked).text).toEqual({
        type: 'attachment.chat.image',
        attachmentId: 1,
        ...ref,
      });

      const answer = { type: 'attachment.chat.image.data', attachmentId: 1, ...ref };
      const image = nextMessage(browser);
      runner.send(JSON.stringify({ ...answer, data: 'aW1hZ2U=' }));
      expect((await image).text).toEqual({ type: 'chat.image.data', ...ref, data: 'aW1hZ2U=' });
      const none = nextMessage(browser);
      runner.send(JSON.stringify(answer));
      expect((await none).text).toEqual({ type: 'chat.image.data', ...ref });
    });

    it('holds a browser to eight images on their way, and lets one more go as each lands', async () => {
      // What breaks this: a guest asking in a loop, whose answers would go
      // ahead of the owner's terminal on the host's link.
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser } = await attached(IMAGES, { chatImages: true });
      const asked: number[] = [];
      runner.on('message', (data) => {
        const message = JSON.parse(String(data));
        if (message.type === 'attachment.chat.image') asked.push(message.index);
      });
      const ask = (index: number) =>
        browser.send(JSON.stringify({ type: 'chat.image', at: 0, index }));
      for (let index = 0; index < 12; index += 1) ask(index);
      const landed = nextMessage(browser);
      await vi.waitFor(() => expect(asked).toHaveLength(8));
      runner.send(
        JSON.stringify({ type: 'attachment.chat.image.data', attachmentId: 1, at: 0, index: 0 }),
      );
      await landed;
      ask(20);
      await vi.waitFor(() => expect(asked).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 20]));

      // Eight that never come do not end a browser's images: each gives up its place in time.
      const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 15_000);
      ask(30);
      await vi.waitFor(() => expect(asked.at(-1)).toBe(30));
      clock.mockRestore();
    });

    it.each([
      ['a runner that sends its previews in the entries', ['attachment.chat'], true],
      ['a browser that cannot ask', IMAGES, false],
    ])('leaves the images in the entries for %s', async (_, capabilities, chatImages) => {
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser, sent } = await attached(capabilities, { chatImages });
      expect(sent).not.toHaveProperty('chatImages');
      if (!chatImages) return;
      const next = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'chat.image', ...ref }));
      browser.close();
      expect((await next).text).toMatchObject({ type: 'session.detach' });
    });

    it.each([
      [true, ATTACH_CLOSE_CODES.REATTACH],
      [undefined, ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE],
    ])('closes with whether the terminal is still there (%s)', async (reattach, code) => {
      const { runner, browser } = await attached();
      const gone = closed(browser);
      runner.send(JSON.stringify({ type: 'attachment.closed', attachmentId: 1, reattach }));
      await expect(gone).resolves.toMatchObject({ code });
    });

    it('drops them for a person the flag is off for', async () => {
      const { runner, browser } = await attached();
      const heard: unknown[] = [];
      browser.on('message', (data) => heard.push(JSON.parse(String(data))));
      const gone = closed(browser);
      runner.send(JSON.stringify({ type: 'attachment.chat', attachmentId: 1, entries: [entry] }));
      // Everything this browser hears before the runner closes the attachment, in order.
      runner.send(JSON.stringify({ type: 'attachment.closed', attachmentId: 1 }));
      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE });
      expect(heard).not.toContainEqual(expect.objectContaining({ type: 'chat' }));
    });
  });

  describe('through a share', () => {
    const SHARE = 'e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b';
    const VIEWER = testId<UserId>('f0e1d2c3-b4a5-4697-8a9b-cadbecfd0e1f');

    function shareTicket(readOnly: boolean, viewerUserId: UserId = VIEWER): string {
      const ticket = `s-${Math.random().toString(36).slice(2)}`;
      h.tickets.set(`attach:${ticket}`, {
        sessionId: SESSION,
        organizationId: ORG,
        window: 0,
        userId: USER,
        share: { shareId: SHARE, readOnly, viewerUserId },
      });
      return ticket;
    }

    /** What the share's own judgment answers: still open for this guest, or not. */
    function shareIs(admits: boolean) {
      vi.mocked(h.shares.shareAdmits).mockResolvedValue(admits);
    }

    async function attachedThrough(
      ticket: string,
      capabilities?: string[],
      viewport: { inputStream?: string } = {},
    ) {
      const runner = await runnerUp(h, capabilities ? { capabilities } : undefined);
      sockets.push(runner);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
      sockets.push(browser);
      await opened(browser);
      const attach = nextMessage(runner);
      const attached = nextMessage(browser);
      browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24, ...viewport }));
      const message = (await attach).text;
      const said = (await attached).text;
      expect(said).toMatchObject({ type: 'attached', window: 0 });
      return { runner, browser, attach: message, attached: said };
    }

    it('never offers a direct path through a share, whatever the flag says', async () => {
      shareIs(true);
      vi.mocked(h.flags.isEnabled).mockReturnValue(true);
      const runner = await runnerUp(h, {
        capabilities: ['attachment.direct', 'attachment.direct.proof'],
      });
      sockets.push(runner);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [shareTicket(false)]);
      sockets.push(browser);
      await opened(browser);
      const attached = nextMessage(browser);
      browser.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
      expect((await attached).text).toEqual({ type: 'attached', window: 0 });
    });

    it('relays the transcript to a guest when the sharer has the chat view', async () => {
      shareIs(true);
      vi.mocked(h.flags.isEnabled).mockImplementation((key) => key === 'session_chat_view');
      const { runner, browser } = await attachedThrough(shareTicket(true));
      expect(h.flags.isEnabled).toHaveBeenCalledWith('session_chat_view', {
        userId: USER,
        organizationId: ORG,
      });

      const entry = '{"type":"user","message":{"role":"user","content":"fix it"}}';
      const chat = nextMessage(browser);
      runner.send(
        JSON.stringify({ type: 'attachment.chat', attachmentId: 1, reset: true, entries: [entry] }),
      );
      expect((await chat).text).toEqual({ type: 'chat', reset: true, entries: [entry] });
    });

    it('attaches a read share read-only and never forwards its keystrokes', async () => {
      shareIs(true);
      const { runner, browser, attach } = await attachedThrough(shareTicket(true));
      expect(attach).toMatchObject({ type: 'session.attach', readOnly: true });

      // Regression guard: a watcher's typing reaching the PTY is a shell for
      // anyone a session is shared with to watch. The resize after it is what arrives.
      const next = nextMessage(runner);
      browser.send(Buffer.from('rm -rf ~\r'), { binary: true });
      browser.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
      expect((await next).text).toMatchObject({ type: 'session.resize', cols: 100 });
    });

    it('lets a read share scroll back: its ask reaches the runner and the page comes back', async () => {
      // What breaks this: a watcher's terminal that cannot scroll at all, since
      // its wheel never reaches tmux.
      shareIs(true);
      const { runner, browser } = await attachedThrough(shareTicket(true), ['attachment.history']);
      const asked = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'history.ask', lines: 5000 }));
      expect((await asked).text).toEqual({
        type: 'attachment.history',
        attachmentId: 1,
        lines: 5000,
      });

      const page = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.history.page',
          attachmentId: 1,
          text: '\u001b[32mok\u001b[0m\n',
          truncated: true,
        }),
      );
      expect((await page).text).toEqual({
        type: 'history',
        text: '\u001b[32mok\u001b[0m\n',
        truncated: true,
      });
    });

    it('relays how much of a browser’s typing reached the terminal', async () => {
      // What breaks this: keys on their way when a connection dropped are lost,
      // since only the host knows how many arrived.
      shareIs(true);
      const { runner, browser, attach, attached } = await attachedThrough(
        shareTicket(false),
        ['attachment.input.received'],
        { inputStream: INPUT_STREAM },
      );
      expect(attach).toMatchObject({ inputStream: INPUT_STREAM });
      expect(attached).toEqual({ type: 'attached', window: 0, input: true });
      const received = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.input.received',
          attachmentId: 1,
          bytes: 12,
          resumed: true,
        }),
      );
      expect((await received).text).toEqual({ type: 'input.received', bytes: 12, resumed: true });
    });

    it.each([
      ['a runner that does not count typing', false, []],
      ['a watcher, who types nothing', true, ['attachment.input.received']],
    ])('promises no count of the typing for %s', async (_who, readOnly, capabilities) => {
      // What breaks this: a browser that holds every key for a count that
      // never comes.
      shareIs(true);
      const { attach, attached } = await attachedThrough(shareTicket(readOnly), capabilities, {
        inputStream: INPUT_STREAM,
      });
      expect(attach).not.toHaveProperty('inputStream');
      expect(attached).not.toHaveProperty('input');
    });

    it('holds a watcher to one scrollback ask in flight', async () => {
      // What breaks this: a guest asking in a loop, each page a frame ahead
      // of every PTY frame on the host's link, starving the owner's terminals.
      shareIs(true);
      const { runner, browser } = await attachedThrough(shareTicket(true), ['attachment.history']);
      const asked = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'history.ask', lines: 5000 }));
      expect((await asked).text).toMatchObject({ type: 'attachment.history' });

      // Asked again before its page came: dropped; the resize is what arrives.
      const next = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'history.ask', lines: 5000 }));
      browser.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
      expect((await next).text).toMatchObject({ type: 'session.resize' });

      // Its page came, a failed one, which the guest is told as such: the
      // next ask goes through.
      const page = nextMessage(browser);
      runner.send(
        JSON.stringify({
          type: 'attachment.history.page',
          attachmentId: 1,
          text: '',
          failed: true,
        }),
      );
      expect((await page).text).toEqual({ type: 'history', text: '', failed: true });
      const again = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'history.ask', lines: 5000 }));
      expect((await again).text).toMatchObject({ type: 'attachment.history' });
    });

    it('never asks a runner that does not answer for the scrollback', async () => {
      // What breaks this: a message the runner does not know, sent to one
      // that predates it, or a browser not told, which waits on a page that
      // never comes and says the read failed.
      shareIs(true);
      const { runner, browser, attached } = await attachedThrough(shareTicket(true));
      expect(attached).toEqual({ type: 'attached', window: 0 });
      const next = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'history.ask', lines: 5000 }));
      browser.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
      expect((await next).text).toMatchObject({ type: 'session.resize', cols: 100 });
    });

    it('relays a read share’s credit, without which its own pane stalls after one window', async () => {
      shareIs(true);
      const { runner, browser } = await attachedThrough(shareTicket(true));
      const credit = nextMessage(runner);
      browser.send(JSON.stringify({ type: 'credit', bytes: 4096 }));
      expect((await credit).text).toEqual({
        type: 'attachment.credit',
        attachmentId: 1,
        bytes: 4096,
      });
    });

    it('forwards a write share’s keystrokes, judged as the person who shared it', async () => {
      shareIs(true);
      const { runner, browser, attach } = await attachedThrough(shareTicket(false));
      expect(attach).not.toHaveProperty('readOnly');
      expect(h.workspaces.isMember).toHaveBeenCalledWith(ORG, USER);

      const input = nextMessage(runner);
      browser.send(Buffer.from('ls\r'), { binary: true });
      expect(((await input).bytes as Buffer).subarray(4).toString()).toBe('ls\r');
    });

    it('refuses a share that was stopped or expired before the socket opened', async () => {
      shareIs(false);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [shareTicket(false)]);
      sockets.push(browser);
      const gone = closed(browser);
      const why = nextMessage(browser);
      await opened(browser);

      expect((await why).text).toEqual({ type: 'closed', reason: 'unauthorized' });
      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.UNAUTHORIZED });
      expect(h.shares.shareAdmits).toHaveBeenCalledWith(
        SHARE,
        SESSION,
        USER,
        expect.any(Object),
        false,
      );
    });

    it('closes a terminal open through a share once a re-check finds it stopped', async () => {
      shareIs(true);
      h.browsers.reauthorizeIntervalMs = 25;
      const { browser } = await attachedThrough(shareTicket(false));
      const gone = closed(browser);
      shareIs(false);

      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.UNAUTHORIZED });
    });

    it('closes once the person who shared it may no longer update the session', async () => {
      shareIs(true);
      h.browsers.reauthorizeIntervalMs = 25;
      const { browser } = await attachedThrough(shareTicket(false));
      const gone = closed(browser);
      // Still a member, still on the host: only the role that let them open
      // a terminal was taken away. Their own ticket was judged on it at mint;
      // a share mints with nobody signed in as them, so the relay asks.
      vi.mocked(h.abilities.forRequest).mockResolvedValue(
        defineAbilitiesFromPermissions([
          { action: 'read', subject: 'Session', conditions: { organizationId: ORG } },
        ]),
      );

      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
      expect(h.abilities.forRequest).toHaveBeenCalledWith({
        user: expect.objectContaining({ id: USER }),
        tenant: { organizationId: ORG },
      });
    });

    it('asks the share about the guest as their account is now', async () => {
      shareIs(true);
      vi.mocked(h.owners.findActiveOwner).mockImplementation(async (id) =>
        id === VIEWER ? activeOwner({ id, email: 'ada@example.com' }) : activeOwner({ id }),
      );
      await attachedThrough(shareTicket(true, VIEWER));

      // A `people` share's list is matched against this, so an address
      // changed since mint is judged as the one the account has now.
      expect(h.shares.shareAdmits).toHaveBeenCalledWith(
        SHARE,
        SESSION,
        USER,
        { userId: VIEWER, email: 'ada@example.com', emailVerified: true },
        true,
      );
    });

    it('closes when the guest’s own account may no longer act', async () => {
      shareIs(true);
      vi.mocked(h.owners.findActiveOwner).mockImplementation(async (id) =>
        id === VIEWER ? null : activeOwner({ id }),
      );
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [shareTicket(true, VIEWER)]);
      sockets.push(browser);
      const gone = closed(browser);
      await opened(browser);

      await expect(gone).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.FORBIDDEN });
    });
  });

  it('closes with 1011, rather than crashing, when a lookup throws', async () => {
    const error = vi.spyOn(Logger.prototype, 'error');
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      vi.mocked(h.lookup.findAttachTarget).mockRejectedValueOnce(new Error('db down'));
      const ticket = issueTicket(h);
      const browser = ws(h.origin, '/api/v1/relay/attach', {}, [ticket]);
      sockets.push(browser);
      const messages: unknown[] = [];
      browser.on('message', (data) => messages.push(JSON.parse(String(data))));
      const gone = closed(browser);
      await opened(browser);
      // 1011 is not a final code for the console: it retries, as it should
      // for a store that is down rather than a session that is gone.
      await expect(gone).resolves.toMatchObject({ code: 1011 });
      expect(messages).toEqual([]);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Socket ticket could not be judged', socket: 'attach' }),
      );
      expect(JSON.stringify(error.mock.calls)).not.toContain(ticket);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('device attach socket', () => {
  function deviceTicket(share?: AttachTicket['share']): string {
    const ticket = `d-${Math.random().toString(36).slice(2)}`;
    h.tickets.set(`attach:${ticket}`, {
      sessionId: SESSION,
      organizationId: ORG,
      window: 0,
      userId: USER,
      target: 'device',
      ...(share ? { share } : {}),
    });
    return ticket;
  }

  it('opens the session’s device on a runner that streams one, relays its frames, credit, input and device picks, and detaches', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    const runner = await runnerUp(h, { capabilities: ['device.screen'] });
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [deviceTicket()]);
    sockets.push(browser);
    const attachedLater = nextMessage(browser);
    await opened(browser);

    // No viewport to wait for: the device is asked for at once, by session,
    // never by a device the browser names.
    const attach = await nextMessage(runner);
    expect(attach.text).toMatchObject({
      type: 'device.attach',
      sessionId: SESSION,
      attachmentId: 1,
    });
    expect((await attachedLater).text).toEqual({ type: 'attached', window: 0 });

    const info = nextMessage(browser);
    runner.send(
      JSON.stringify({
        type: 'device.info',
        attachmentId: 1,
        serial: 'emulator-5554',
        name: 'Android emulator',
        platform: 'android',
        devices: [
          { serial: 'emulator-5554', name: 'Android emulator', platform: 'android', free: true },
          { serial: 'emulator-5556', name: 'Pixel 7', platform: 'android', free: true },
        ],
      }),
    );
    expect((await info).text).toEqual({
      type: 'device',
      serial: 'emulator-5554',
      name: 'Android emulator',
      platform: 'android',
      devices: [
        { serial: 'emulator-5554', name: 'Android emulator', platform: 'android', free: true },
        { serial: 'emulator-5556', name: 'Pixel 7', platform: 'android', free: true },
      ],
    });

    // A frame of the screen reaches the browser bare.
    const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const frame = nextMessage(browser);
    runner.send(Buffer.concat([Buffer.from([0, 0, 0, 1]), jpeg]), { binary: true });
    expect((await frame).bytes).toEqual(jpeg);

    const credit = nextMessage(runner);
    browser.send(JSON.stringify({ type: 'credit', bytes: jpeg.length }));
    expect((await credit).text).toEqual({ type: 'attachment.credit', attachmentId: 1, bytes: 7 });

    const tap = nextMessage(runner);
    browser.send(JSON.stringify({ type: 'device.input', kind: 'tap', x: 0.5, y: 0.25 }));
    expect((await tap).text).toEqual({
      type: 'device.input',
      attachmentId: 1,
      kind: 'tap',
      x: 0.5,
      y: 0.25,
    });

    // A drag reaches the runner with its pace and whether it was a flick.
    const swipe = nextMessage(runner);
    const flick = {
      kind: 'swipe',
      x: 0.5,
      y: 0.8,
      toX: 0.5,
      toY: 0.2,
      durationMs: 90,
      momentum: true,
    };
    browser.send(JSON.stringify({ type: 'device.input', ...flick }));
    expect((await swipe).text).toEqual({ type: 'device.input', attachmentId: 1, ...flick });

    const pick = nextMessage(runner);
    browser.send(JSON.stringify({ type: 'device.select', serial: 'emulator-5556' }));
    expect((await pick).text).toEqual({
      type: 'device.select',
      attachmentId: 1,
      serial: 'emulator-5556',
    });

    const detach = nextMessage(runner);
    browser.close();
    expect((await detach).text).toMatchObject({ type: 'device.detach', attachmentId: 1 });
    expect(h.registry.find(HOST)?.attachmentCount).toBe(0);
  });

  it('refuses a device on a host whose runner cannot stream one, without asking it', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    const runner = await runnerUp(h);
    sockets.push(runner);
    const sent = vi.fn();
    runner.on('message', sent);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [deviceTicket()]);
    sockets.push(browser);
    const refusal = nextMessage(browser);
    await opened(browser);
    expect((await refusal).text).toMatchObject({ type: 'refused', code: 'DEV_001' });
    await expect(closed(browser)).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.REFUSED });
    expect(sent).not.toHaveBeenCalled();
  });

  it('refuses a device to someone the session_device_preview flag is off for', async () => {
    const runner = await runnerUp(h, { capabilities: ['device.screen'] });
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [deviceTicket()]);
    sockets.push(browser);
    const refusal = nextMessage(browser);
    await opened(browser);
    expect((await refusal).text).toMatchObject({ type: 'refused', code: 'DEV_001' });
    expect(h.flags.isEnabled).toHaveBeenCalledWith('session_device_preview', {
      userId: USER,
      organizationId: ORG,
    });
  });

  it('drops a watcher’s input and picks: a read-only share sees the device and cannot touch or switch it', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    vi.mocked(h.shares.shareAdmits).mockResolvedValue(true);
    vi.mocked(h.owners.findActiveOwner).mockResolvedValue(
      activeOwner({ id: USER, email: 'guest@example.com' }),
    );
    const runner = await runnerUp(h, { capabilities: ['device.screen'] });
    sockets.push(runner);
    const sent: unknown[] = [];
    const browser = ws(h.origin, '/api/v1/relay/attach', {}, [
      deviceTicket({ shareId: 'share-1', readOnly: true, viewerUserId: USER }),
    ]);
    sockets.push(browser);
    await opened(browser);
    await nextMessage(runner); // device.attach
    runner.on('message', (data) => sent.push(String(data)));
    browser.send(JSON.stringify({ type: 'device.input', kind: 'tap', x: 0.5, y: 0.5 }));
    browser.send(JSON.stringify({ type: 'device.select', serial: 'emulator-5556' }));
    browser.send(JSON.stringify({ type: 'credit', bytes: 10 }));
    const credit = await nextMessage(runner);
    expect(credit.text).toMatchObject({ type: 'attachment.credit' });
    expect(sent.some((text) => String(text).includes('device.input'))).toBe(false);
    expect(sent.some((text) => String(text).includes('device.select'))).toBe(false);
  });
});

describe('desktop socket', () => {
  function desktopTicket(): string {
    const ticket = `k-${Math.random().toString(36).slice(2)}`;
    h.tickets.set(`desktop:${ticket}`, { hostId: HOST, organizationId: ORG, userId: USER });
    return ticket;
  }

  /** A binary frame on the link: the attachment id, big-endian, then the bytes. */
  function linkFrame(attachmentId: number, bytes: Buffer): Buffer {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(attachmentId);
    return Buffer.concat([head, bytes]);
  }

  it('opens the host’s desktop watching, carries RFB both ways, hands control over on request, and closes', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    const runner = await runnerUp(h, { capabilities: ['desktop.stream'] });
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/desktop', {}, [desktopTicket()]);
    sockets.push(browser);
    const open = nextMessage(runner);
    await opened(browser);

    // A desktop is the host's, and starts watching: the browser names neither.
    expect((await open).text).toMatchObject({
      type: 'desktop.open',
      attachmentId: 1,
      control: false,
    });
    const ready = nextMessage(browser);
    runner.send(JSON.stringify({ type: 'desktop.opened', attachmentId: 1 }));
    expect((await ready).text).toEqual({ type: 'desktop', control: false });

    // The runner's RFB reaches the browser bare, and is credited to the runner.
    const version = Buffer.from('RFB 003.008\n');
    const greeting = nextMessage(browser);
    const credited = nextMessage(runner);
    runner.send(linkFrame(1, version), { binary: true });
    expect((await greeting).bytes).toEqual(version);
    expect((await credited).text).toEqual({
      type: 'attachment.credit',
      attachmentId: 1,
      bytes: version.length,
    });

    // The browser's RFB reaches the runner under the attachment id.
    const answer = nextMessage(runner);
    browser.send(version);
    expect((await answer).bytes).toEqual(linkFrame(1, version));

    // Where the host's pointer is, which the screen-sharing server never
    // says, reaches the browser as a frame of its own, without the
    // attachment id the browser never named.
    const pointer = nextMessage(browser);
    runner.send(
      JSON.stringify({
        type: 'desktop.pointer',
        attachmentId: 1,
        x: 812.5,
        y: 431,
        width: 1920,
        height: 1080,
      }),
    );
    expect((await pointer).text).toEqual({
      type: 'pointer',
      x: 812.5,
      y: 431,
      width: 1920,
      height: 1080,
    });

    const control = nextMessage(runner);
    const told = nextMessage(browser);
    browser.send(JSON.stringify({ type: 'desktop.control', control: true }));
    expect((await control).text).toEqual({
      type: 'desktop.control',
      attachmentId: 1,
      control: true,
    });
    expect((await told).text).toEqual({ type: 'desktop', control: true });

    const close = nextMessage(runner);
    browser.close();
    expect((await close).text).toEqual({ type: 'desktop.close', attachmentId: 1 });
  });

  it('refuses a desktop on a host whose runner cannot share one, without asking it', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    const runner = await runnerUp(h);
    sockets.push(runner);
    const sent = vi.fn();
    runner.on('message', sent);
    const browser = ws(h.origin, '/api/v1/relay/desktop', {}, [desktopTicket()]);
    sockets.push(browser);
    const refusal = nextMessage(browser);
    await opened(browser);
    expect((await refusal).text).toMatchObject({ type: 'refused', code: 'DESKTOP_001' });
    await expect(closed(browser)).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.REFUSED });
    expect(sent).not.toHaveBeenCalled();
  });

  it('relays the runner’s refusal, so the console can say the host does not share it', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    const runner = await runnerUp(h, { capabilities: ['desktop.stream'] });
    sockets.push(runner);
    const browser = ws(h.origin, '/api/v1/relay/desktop', {}, [desktopTicket()]);
    sockets.push(browser);
    const open = nextMessage(runner);
    await opened(browser);
    const { commandId } = (await open).text as { commandId: string };
    const refusal = nextMessage(browser);
    runner.send(
      JSON.stringify({
        type: 'command.failed',
        commandId,
        code: 'DESKTOP_001',
        detail: 'turn it on on the host: runner desktop on',
      }),
    );
    expect((await refusal).text).toEqual({
      type: 'refused',
      code: 'DESKTOP_001',
      detail: 'turn it on on the host: runner desktop on',
    });
    await expect(closed(browser)).resolves.toMatchObject({ code: ATTACH_CLOSE_CODES.REFUSED });
  });

  it('refuses a ticket whose holder may no longer use the host, before asking the runner', async () => {
    vi.mocked(h.flags.isEnabled).mockReturnValue(true);
    vi.mocked(h.hostAccess.assertUsable).mockRejectedValue(new AppError(HostErrors.NOT_FOUND));
    const runner = await runnerUp(h, { capabilities: ['desktop.stream'] });
    sockets.push(runner);
    const sent = vi.fn();
    runner.on('message', sent);
    const browser = ws(h.origin, '/api/v1/relay/desktop', {}, [desktopTicket()]);
    sockets.push(browser);
    const verdict = nextMessage(browser);
    await opened(browser);
    expect((await verdict).text).toEqual({ type: 'closed', reason: 'missing' });
    await expect(closed(browser)).resolves.toMatchObject({
      code: ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE,
    });
    expect(sent).not.toHaveBeenCalled();
  });

  it('refuses a terminal’s attach ticket on the desktop socket', async () => {
    const browser = ws(h.origin, '/api/v1/relay/desktop', {}, [issueTicket(h)]);
    sockets.push(browser);
    const verdict = nextMessage(browser);
    await opened(browser);
    expect((await verdict).text).toEqual({ type: 'closed', reason: 'unauthorized' });
  });
});
