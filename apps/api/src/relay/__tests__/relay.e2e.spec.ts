import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, systemClock, Time } from '@oppenheimer/backend-core';
import type { HostId, OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { scopeResolverFake } from '../../__tests__/platform-fakes.spec-support';
import { abilityFake } from '../../auth/__tests__/auth-ports.spec-support';
import type { CredentialOwnerPort } from '../../auth/application/credential-owner.port';
import { flagEvaluatorFake } from '../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { repositoryAccessFake } from '../../github/__tests__/github-ports.spec-support';
import {
  hostAccessFake,
  hostKeyFake,
  hostRepositoryFake,
} from '../../hosts/__tests__/hosts-ports.spec-support';
import { HostAssertionResolver } from '../../hosts/application/credentials/host-assertion.resolver';
import type { HostPresencePort } from '../../hosts/application/presence/host-presence.port';
import type { HostRemoteControlPort } from '../../hosts/application/settings/host-remote-control.port';
import { HostEntity } from '../../hosts/domain/host.entity';
import { keyFingerprint } from '../../hosts/infrastructure/host-assertion.util';
import { InProcessLinkReplies } from '../../links/infrastructure/in-process-link-replies.adapter';
import { InProcessLinkStreams } from '../../links/infrastructure/in-process-link-streams.adapter';
import { InProcessLinkRegistry } from '../../links/infrastructure/link-registry.adapter';
import type { WorkspaceLookupPort } from '../../organizations/application/workspace-lookup.port';
import { sessionSpawnFake } from '../../sessions/__tests__/sessions-ports.spec-support';
import type {
  RecordSessionEventsPort,
  RunnerEventBatch,
} from '../../sessions/application/runner-events/record-session-events.port';
import type { SessionReconciliationPort } from '../../sessions/application/runner-events/session-reconciliation.port';
import type {
  AttachTicket,
  SessionLookupPort,
} from '../../sessions/application/session-lookup.port';
import { RelayHostBrowserAdapter } from '../../sessions/modules/host-access/infrastructure/relay-host-browser.adapter';
import { RelayHostComputerAdapter } from '../../sessions/modules/host-access/infrastructure/relay-host-computer.adapter';
import { sessionShareAdmissionFake } from '../../sessions/modules/sharing/__tests__/sharing-ports.spec-support';
import { HostUnpairedDomainEventHandler } from '../application/event-handlers/host-unpaired.domain-event-handler';
import { BotHomeLinkProcessor } from '../infrastructure/bot-home-link.processor';
import { BrowserAttachGateway } from '../infrastructure/browser-attach.gateway';
import { CredentialsProcessor } from '../infrastructure/credentials.processor';
import { DesktopAttachGateway } from '../infrastructure/desktop-attach.gateway';
import { RelayEventsProcessor } from '../infrastructure/relay-events.processor';
import { RelayUpgradeGateway } from '../infrastructure/relay-upgrade.gateway';
import { RunnerLinkGateway } from '../infrastructure/runner-link.gateway';
import { SessionSpawnProcessor } from '../infrastructure/session-spawn.processor';
import { TelegramLinkProcessor } from '../infrastructure/telegram-link.processor';
import { WhatsappLinkProcessor } from '../infrastructure/whatsapp-link.processor';

/** The owner's remote control switch, sent at each hello; nothing here reads what it sends. */
const remoteControl: HostRemoteControlPort = {
  sendToHost: async () => {},
  sendToOwner: async () => {},
};

/**
 * The real runner binary against the real relay, minus Postgres and Redis. Real: the
 * Go runner (`runner run`) with an Ed25519 identity verified by the real
 * `HostAssertionResolver`, both gateways, tmux, git (a public repository is cloned)
 * and the frame layout. Faked: the rows (host, session, ticket) and the log, which
 * record what the relay hands them.
 *
 * `pnpm --filter @oppenheimer/api test:relay-e2e` runs it (`vitest.e2e.config.ts`);
 * `pnpm test` leaves it out: it needs `go`, `tmux`, `git` and the network, and is
 * slow. `claude` is a shim on PATH that prints its argv and execs a shell, so the
 * launch argv is observable and the pane interactive.
 */
const RUNNER_DIR = resolve(__dirname, '..', '..', '..', '..', 'runner');
const HOST = testId<HostId>('a1b2c3d4-0000-4000-8000-000000000001');
const ORG = testId<OrganizationId>('a1b2c3d4-0000-4000-8000-000000000002');
const USER = testId<UserId>('a1b2c3d4-0000-4000-8000-000000000003');
const SESSION = testId<SessionId>('a1b2c3d4-0000-4000-8000-000000000004');
const CHECKOUT = 'a1b2c3d4-0000-4000-8000-000000000005';
const CP_FINGERPRINT = 'c'.repeat(64);

interface World {
  server: Server;
  origin: string;
  registry: InProcessLinkRegistry;
  batches: RunnerEventBatch[];
  tickets: Map<string, AttachTicket>;
  runner: ChildProcess;
  log: string[];
  scratch: string;
  replies: InProcessLinkReplies;
  /** The runner's own directory (`RUNNER_HOME`), where its settings live. */
  home: string;
}

function hostKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  // The runner's store holds the 64-byte private key (seed ‖ public), base64.
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  return {
    publicBase64: raw.toString('base64'),
    privateBase64: Buffer.concat([seed, raw]).toString('base64'),
  };
}

async function boot(): Promise<World> {
  Logger.overrideLogger(false);
  const scratch = join(tmpdir(), `relay-e2e-${process.pid}`);
  const home = join(scratch, 'home');
  const workspaces = join(scratch, 'workspaces');
  const bin = join(scratch, 'bin');
  for (const dir of [home, workspaces, bin]) mkdirSync(dir, { recursive: true });
  execFileSync('go', ['build', '-o', join(bin, 'runner'), './cmd/runner'], {
    cwd: RUNNER_DIR,
    stdio: 'inherit',
  });
  writeFileSync(
    join(bin, 'claude'),
    '#!/bin/sh\nprintf "CLAUDE-SHIM argv=%s\\n" "$*"\nexec sh -i\n',
  );
  chmodSync(join(bin, 'claude'), 0o755);

  const keys = hostKeypair();
  const server = createServer((_request, response) => response.writeHead(404).end());
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  writeFileSync(
    join(home, 'config.json'),
    JSON.stringify({
      hostId: HOST,
      name: 'e2e',
      controlPlaneUrl: origin,
      fingerprint: CP_FINGERPRINT,
      publicKey: keys.publicBase64,
      // The account the pairing answered: the work folder's top level.
      accountId: USER,
      channel: 'stable',
      registeredAt: new Date().toISOString(),
    }),
  );
  writeFileSync(join(home, 'host.key'), keys.privateBase64, { mode: 0o600 });
  chmodSync(home, 0o700);

  const host = HostEntity.create({
    id: HOST,
    props: {
      ownerUserId: USER,
      name: 'e2e',
      hostname: null,
      os: null,
      arch: null,
      runnerVersion: null,
      capabilities: null,
      publicKey: keys.publicBase64,
      publicKeyFingerprint: keyFingerprint(keys.publicBase64) as string,
      lastSeenAt: null,
      unpairedAt: null,
      issuedVerified: true,
    },
  });
  const hosts = hostRepositoryFake({
    findOneByIdForMachine: vi.fn().mockResolvedValue(Some(host)),
  });
  const tickets = new Map<string, AttachTicket>();
  const cache = memoryCacheFake();
  cache.setIfAbsent.mockResolvedValue(true);
  cache.take.mockImplementation(async (key) => {
    const value = tickets.get(key);
    tickets.delete(key);
    return value;
  });
  const config = new ConfigService({
    'hosts.controlPlaneUrl': origin,
    'hosts.signingKeyFingerprint': CP_FINGERPRINT,
    'app.frontendUrl': 'http://localhost:3000',
    'app.trustProxy': 0,
  });

  const batches: RunnerEventBatch[] = [];
  const events: RecordSessionEventsPort = {
    record: async (batch) => {
      batches.push(batch);
      return {
        batchId: batch.batchId,
        accepted: batch.events.map((e) => e.idempotencyKey),
        rejected: [],
      };
    },
  };
  const presence: HostPresencePort = {
    observe: vi.fn().mockResolvedValue('recorded'),
    connectedFrom: vi.fn().mockResolvedValue(undefined),
  };
  const reconciliation: SessionReconciliationPort = {
    reconcile: vi
      .fn()
      .mockResolvedValue({ redispatched: [], stopped: [], reclosed: [], restopped: [] }),
    settleStops: vi.fn().mockResolvedValue(undefined),
  };
  const shares = sessionShareAdmissionFake({ shareAdmits: async () => false });
  const lookup: SessionLookupPort = {
    findAttachTarget: async (id) =>
      id === SESSION ? { id, organizationId: ORG, hostId: HOST, state: 'live' } : null,
    findCredentialTarget: vi.fn().mockResolvedValue(null),
  };
  const workspaces_: WorkspaceLookupPort = {
    slugOf: vi.fn().mockResolvedValue('jordi'),
    isMember: vi.fn().mockResolvedValue(true),
    ownedBy: vi.fn().mockResolvedValue([]),
    ownedOnlyBy: vi.fn().mockResolvedValue([]),
    ownerOf: vi.fn().mockResolvedValue(null),
  };

  const registry = new InProcessLinkRegistry(new FakeClock(Time.fromEpochMilliseconds(0)));
  const owners: CredentialOwnerPort = {
    findActiveOwner: vi.fn().mockResolvedValue({ id: USER }),
    requireActiveOwner: vi.fn().mockResolvedValue({ id: USER }),
  };
  const assertions = new HostAssertionResolver(
    hosts,
    cache,
    config,
    owners,
    {
      isBurned: async () => false,
    },
    systemClock,
  );
  const replies = new InProcessLinkReplies();
  const runners = new RunnerLinkGateway(
    assertions,
    registry,
    new RelayEventsProcessor(events, presence, reconciliation, remoteControl, systemClock),
    new CredentialsProcessor(lookup, repositoryAccessFake(), hostKeyFake(), owners),
    new SessionSpawnProcessor(sessionSpawnFake()),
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
    workspaces_,
    config,
    scopeResolverFake({ resolve: async () => emptyScope(USER, ORG) }),
    hostAccessFake({ assertUsable: vi.fn().mockResolvedValue({ probedTools: null }) }),
    owners,
    abilityFake(),
    // The direct path stays off here: this suite proves the relay's.
    flagEvaluatorFake({ isEnabled: () => false }),
  );
  const desktops = new DesktopAttachGateway(
    cache,
    registry,
    workspaces_,
    config,
    scopeResolverFake({ resolve: async () => emptyScope(USER, ORG) }),
    hostAccessFake({ assertUsable: vi.fn().mockResolvedValue({ probedTools: null }) }),
    owners,
    flagEvaluatorFake({ isEnabled: () => true }),
  );
  new RelayUpgradeGateway(new HttpAdapterHost(), runners, browsers, desktops).mount(server);

  const log: string[] = [];
  const runner = spawn(join(bin, 'runner'), ['run'], {
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      HOME: scratch,
      RUNNER_HOME: home,
      RUNNER_WORKSPACES: workspaces,
      RUNNER_LOG_LEVEL: 'debug',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  runner.stdout?.on('data', (chunk) => log.push(String(chunk)));
  runner.stderr?.on('data', (chunk) => log.push(String(chunk)));
  return { server, origin, registry, batches, tickets, runner, log, scratch, replies, home };
}

/** Whether a program this suite drives is installed. */
function onPath(program: string): boolean {
  try {
    execFileSync('which', [program], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function until<T>(what: string, probe: () => T | undefined, ms = 60_000): Promise<T> {
  const started = performance.now();
  while (performance.now() - started < ms) {
    const value = probe();
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

describe('the runner and the relay, end to end', () => {
  let w: World;

  beforeAll(async () => {
    w = await boot();
  }, 180_000);

  afterAll(async () => {
    w?.runner.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 1_000));
    try {
      execFileSync('tmux', ['-L', 'oppenheimer', 'kill-server'], { stdio: 'ignore' });
    } catch {
      // No server left, which is the goal.
    }
    await new Promise<void>((r) => w?.server.close(() => r()));
    if (w && existsSync(w.scratch)) execFileSync('rm', ['-rf', w.scratch]);
  });

  it('dials with its boot assertion, says hello, and is welcomed', async () => {
    const link = await until('the runner link', () => w.registry.find(HOST), 30_000);
    expect(link.hostId).toBe(HOST);
    expect(link.epoch).toBe(1);
    // The relay registers the link on the runner's hello; the runner logs
    // once the welcome reaches it, a moment later.
    await until(
      'the runner to log the link up',
      () => (w.log.join('').includes('control-plane link up') ? true : undefined),
      10_000,
    );
  });

  it('creates a session from session.create: a clone, a worktree, and window 0 running the launch argv', async () => {
    const link = w.registry.find(HOST);
    expect(link).toBeDefined();
    const sent = link?.send({
      type: 'session.create',
      commandId: randomUUID(),
      sessionId: SESSION,
      organizationSlug: 'jordi',
      workspaceId: ORG,
      sessionSlug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
      launch: { model: 'claude-opus-5-5', permission: 'ask', effort: 'xhigh' },
      prompt: 'say hello',
      branch: 'oppenheimer/hello-world/bold-otter-3f9a7k',
      checkouts: [
        {
          checkoutId: CHECKOUT,
          githubRepoId: 1296269,
          repositoryFullName: 'octocat/Hello-World',
          directoryName: 'hello-world',
          baseBranch: 'master',
        },
      ],
      cwdCheckoutId: CHECKOUT,
    });
    expect(sent).toBe(true);
    const started = await until(
      'session.started',
      () => w.batches.flatMap((b) => b.events).find((e) => e.kind === 'session.started'),
      120_000,
    );
    expect(started.idempotencyKey).toMatch(/^run-[0-9a-f]+:\d+$/);
    const payload = JSON.parse(started.payload) as {
      checkouts: { branch: string; path: string }[];
    };
    expect(payload.checkouts[0].branch).toBe('oppenheimer/hello-world/bold-otter-3f9a7k');
    // `session.started` is the pane, made before the clone: the worktree is
    // there once the agent step lands, which is when the agent runs in it.
    await until(
      'the agent step',
      () =>
        w.batches
          .flatMap((b) => b.events)
          .find((e) => {
            if (e.kind !== 'session.step') return false;
            const step = JSON.parse(e.payload) as { step: string; status: string };
            return step.step === 'agent' && step.status === 'done';
          }),
      120_000,
    );
    expect(existsSync(payload.checkouts[0].path)).toBe(true);
    const windows = execFileSync('tmux', [
      '-L',
      'oppenheimer',
      'list-windows',
      '-t',
      `opp-${SESSION}`,
    ]).toString();
    expect(windows).toContain('0:');
  }, 130_000);

  it('attaches a browser, streams the pane, and types into it', async () => {
    const ticket = `t-${randomUUID()}`;
    w.tickets.set(`attach:${ticket}`, {
      sessionId: SESSION,
      organizationId: ORG,
      window: 0,
      userId: USER,
    });
    const browser = new WebSocket(
      `${w.origin.replace('http', 'ws')}/api/v1/relay/attach`,
      [ticket],
      {
        headers: { origin: 'http://localhost:3000' },
      },
    );
    const output: Buffer[] = [];
    const controls: unknown[] = [];
    browser.on('message', (data, isBinary) => {
      if (isBinary) output.push(data as Buffer);
      else controls.push(JSON.parse(String(data)));
    });
    const closed = new Promise<number>((r) => browser.once('close', (code) => r(code)));
    await new Promise<void>((r, reject) => {
      browser.once('open', r);
      browser.once('error', reject);
    });
    browser.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
    await until(
      'attached',
      () => controls.find((c) => (c as { type: string }).type === 'attached'),
      10_000,
    );

    // The pane's tail: the shim printed the launch argv the runner built from
    // the structured launch, and a shell prompt is up.
    const screen = await until(
      'the launch argv on screen',
      () => {
        const text = Buffer.concat(output).toString();
        return text.includes('CLAUDE-SHIM argv=') ? text : undefined;
      },
      20_000,
    );
    // The level reaches the CLI under its own name, for a model that offers it.
    expect(screen).toContain(
      '--model claude-opus-5-5 --permission-mode manual --effort xhigh say hello',
    );

    // Keystrokes: bare bytes in, the shell's echo and output back.
    browser.send(Buffer.from('echo relay-e2e-$((40+2))\r'), { binary: true });
    await until(
      'the command output',
      () => (Buffer.concat(output).toString().includes('relay-e2e-42') ? true : undefined),
      10_000,
    );

    // Closing the tab frees the attachment on both sides.
    browser.close(1000, 'done');
    await closed;
    await until(
      'the attachment freed',
      () => (w.registry.find(HOST)?.attachmentCount === 0 ? true : undefined),
      5_000,
    );
  }, 60_000);

  it('carries out a stop without echoing the entry the control plane already wrote', async () => {
    const link = w.registry.find(HOST);
    link?.send({ type: 'session.stop', commandId: randomUUID(), sessionId: SESSION });
    // tmux no longer holds the session; the worktree survives for Restart.
    await until(
      'tmux to drop the session',
      () => {
        try {
          execFileSync('tmux', ['-L', 'oppenheimer', 'has-session', '-t', `opp-${SESSION}`], {
            stdio: 'ignore',
          });
          return undefined;
        } catch {
          return true;
        }
      },
      20_000,
    );
    // One action, one entry: the API recorded the stop it ordered, so the runner
    // reports nothing for it — a stopped it observes on its own is another matter.
    await new Promise((r) => setTimeout(r, 1_000));
    expect(w.batches.flatMap((b) => b.events).map((e) => e.kind)).not.toContain('session.stopped');
    // What the log would have received, for a person reading the run.
    process.stdout.write(
      `\nrecorded events:\n${w.batches
        .flatMap((b) => b.events)
        .map((e) => `  ${e.idempotencyKey} ${e.kind} ${e.payload}`)
        .join('\n')}\n`,
    );
  }, 30_000);

  // A bot's computer use, from the API's port to a real screen and back:
  // the host refuses until its own switch is on, then a
  // click moves the real pointer and the answer is a picture of that screen.
  // The screen is the virtual one the runner starts where there is none, so
  // it needs xdotool, Xvfb, xauth and ImageMagick's import on this machine.
  it.skipIf(!['xdotool', 'Xvfb', 'xauth', 'import'].every(onPath))(
    'uses the host’s screen for a bot only once the host turns it on, and answers with the screen',
    async () => {
      await until('the runner link', () => w.registry.find(HOST), 30_000);
      const computer = new RelayHostComputerAdapter(w.registry, w.replies);

      await expect(computer.act(HOST, { action: 'screenshot' })).resolves.toMatchObject({
        kind: 'failed',
        code: 'COMPUTER_001',
      });

      // What `runner computer on` writes; read on every action, so no restart.
      writeFileSync(join(w.home, 'computer.json'), '{"enabled":true}\n', { mode: 0o600 });
      const clicked = await computer.act(HOST, { action: 'click', x: 321, y: 123 });
      if (clicked.kind !== 'screen') throw new Error(`no screen: ${JSON.stringify(clicked)}`);
      expect(clicked.screen).toMatchObject({ width: 1280, height: 800 });
      const display = clicked.screen.display;
      expect(display).toMatch(/^:\d+$/);
      // A JPEG, small enough for one frame of the link.
      const image = Buffer.from(clicked.screen.image, 'base64');
      expect(image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
      expect(image.length).toBeLessThanOrEqual(256 * 1024);
      const pointer = execFileSync('xdotool', ['getmouselocation'], {
        // The virtual screen is locked with a key in the runner's own home.
        env: { ...process.env, DISPLAY: display, XAUTHORITY: join(w.scratch, '.Xauthority') },
        encoding: 'utf8',
      });
      expect(pointer).toContain('x:321 y:123');

      await expect(computer.act(HOST, { action: 'click', x: 1279, y: 801 })).resolves.toMatchObject(
        { kind: 'failed', code: 'COMPUTER_003' },
      );
    },
    60_000,
  );

  // A bot's browser, from the API's port to a real Chrome on the host and
  // back: refused until the host's own switch is on, then
  // a page read as refs, a click on a ref that changes it, and the browser
  // closed. It needs Chrome or Chromium on this machine.
  it.skipIf(!['google-chrome', 'chromium', 'chromium-browser'].some(onPath))(
    'drives a browser of the bot’s own once the host turns it on, by the refs of the page',
    async () => {
      await until('the runner link', () => w.registry.find(HOST), 30_000);
      const site = createServer((_request, response) => {
        response.setHeader('content-type', 'text/html');
        response.end(
          '<!doctype html><title>Counter</title><p id="n">clicked 0 times</p>' +
            '<button onclick="n.innerText = \'clicked 1 time\'">Add one</button>',
        );
      });
      await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()));
      const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
      const browser = new RelayHostBrowserAdapter(w.registry, w.replies);
      try {
        await expect(
          browser.act(HOST, { browser: 'juno', action: 'open', url }),
        ).resolves.toMatchObject({ kind: 'failed', code: 'BROWSER_001' });

        // What `runner browser on` writes; read on every action, so no restart.
        writeFileSync(join(w.home, 'browser.json'), '{"enabled":true}\n', { mode: 0o600 });
        await expect(
          browser.act(HOST, { browser: 'juno', action: 'open', url: 'file:///etc/passwd' }),
        ).resolves.toMatchObject({ kind: 'failed', code: 'BROWSER_003' });

        const opened = await browser.act(HOST, {
          browser: 'juno',
          action: 'open',
          url,
          picture: true,
        });
        if (opened.kind !== 'page') throw new Error(`no page: ${JSON.stringify(opened)}`);
        expect(opened.page).toMatchObject({ url, title: 'Counter' });
        const button = opened.page.elements?.find((element) => element.name === 'Add one');
        expect(button).toMatchObject({ role: 'button' });
        // A JPEG of the page, small enough for one frame of the link.
        const image = Buffer.from(opened.page.image ?? '', 'base64');
        expect(image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
        expect(image.length).toBeLessThanOrEqual(256 * 1024);

        await browser.act(HOST, {
          browser: 'juno',
          action: 'click',
          ref: button?.ref,
          snapshot: opened.page.snapshot,
        });
        const read = await browser.act(HOST, { browser: 'juno', action: 'read' });
        if (read.kind !== 'page') throw new Error(`no page: ${JSON.stringify(read)}`);
        expect(read.page.text).toContain('clicked 1 time');

        await expect(
          browser.act(HOST, { browser: 'juno', action: 'close' }),
        ).resolves.toMatchObject({ kind: 'page', page: { closed: true } });
      } finally {
        await new Promise<void>((r) => site.close(() => r()));
      }
    },
    90_000,
  );

  // A submit over the real link:
  // the page names its state and the control that
  // orders, a plain click on it is refused, a submit on a total the page no
  // longer shows places nothing, and one on the page as it is places one
  // order, confirmed by the receipt. A made-up shop on loopback.
  it.skipIf(!['google-chrome', 'chromium', 'chromium-browser'].some(onPath))(
    'submits in the bot’s browser only what the page still shows, once, with its confirmation',
    async () => {
      await until('the runner link', () => w.registry.find(HOST), 30_000);
      let orders = 0;
      const site = createServer((request, response) => {
        response.setHeader('content-type', 'text/html');
        if (request.method === 'POST') {
          orders += 1;
          response.end(
            `<!doctype html><title>Receipt</title><h1>Order confirmed</h1><p>R-${orders}</p>`,
          );
          return;
        }
        response.end(
          '<!doctype html><title>Checkout</title><p>Total: 49.00 EUR</p>' +
            '<form method="post" action="/order"><button>Place order</button></form>',
        );
      });
      await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()));
      const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
      const browser = new RelayHostBrowserAdapter(w.registry, w.replies);
      try {
        writeFileSync(join(w.home, 'browser.json'), '{"enabled":true}\n', { mode: 0o600 });
        const opened = await browser.act(HOST, { browser: 'juno', action: 'open', url });
        if (opened.kind !== 'page') throw new Error(`no page: ${JSON.stringify(opened)}`);
        const place = opened.page.elements?.find((element) => element.name === 'Place order');
        expect(place).toMatchObject({ role: 'button', consequential: true });
        expect(opened.page.snapshot).toMatch(/^p\d+$/);
        const ref = place?.ref ?? '';
        const snapshot = opened.page.snapshot ?? '';

        await expect(
          browser.act(HOST, { browser: 'juno', action: 'click', ref, snapshot }),
        ).resolves.toMatchObject({ kind: 'failed', code: 'BROWSER_006' });
        const submit = {
          browser: 'juno',
          action: 'submit' as const,
          ref,
          snapshot,
          label: 'Place order',
          confirm: 'Order confirmed',
        };
        await expect(
          browser.act(HOST, { ...submit, details: ['Total: 42.00 EUR'] }),
        ).resolves.toMatchObject({ kind: 'failed', code: 'BROWSER_007' });
        expect(orders).toBe(0);

        await expect(
          browser.act(HOST, { ...submit, details: ['Total: 49.00 EUR'] }),
        ).resolves.toMatchObject({
          kind: 'page',
          page: { title: 'Receipt', submitted: 'confirmed' },
        });
        expect(orders).toBe(1);
        await browser.act(HOST, { browser: 'juno', action: 'close' });
      } finally {
        await new Promise<void>((r) => site.close(() => r()));
      }
    },
    90_000,
  );

  it('removed with a clean-up, closes the stopped session and deletes its worktree', async () => {
    const worktrees = () =>
      readdirSync(join(w.scratch, 'workspaces'), { recursive: true, encoding: 'utf8' }).filter(
        // The bare store under repos.noindex/ stays, branch refs and all: a
        // fresh clone later is what the clean-up spares.
        (path) => path.endsWith('hello-world') && !path.includes('/repos.noindex/'),
      );
    // The stop above kept the worktree for a Restart.
    expect(worktrees()).not.toEqual([]);

    new HostUnpairedDomainEventHandler(w.registry).handle({ aggregateId: HOST, wipe: true });

    await until(
      'the runner to close its sessions',
      () => (w.log.join('').includes('closed and removed the sessions') ? true : undefined),
      20_000,
    );
    expect(worktrees()).toEqual([]);
    // Unpaired is terminal: the runner does not dial again.
    expect(w.log.join('')).toContain('the link will not redial');
  }, 30_000);
});
