import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError, Clock, loggedError } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import {
  helloSchema,
  knownCapabilities,
  LINK_MAX_FRAME_BYTES,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  protocolMessageSchema,
  RUNNER_LINK_CLOSE_CODES,
  RUNNER_LINK_REFUSALS,
  welcomeSchema,
} from '@oppenheimer/shared/protocol';
import { type WebSocket, WebSocketServer } from 'ws';
import type { HostAssertionPort } from '../../hosts/application/credentials/host-assertion.port';
import { HOST_ASSERTION } from '../../hosts/hosts.di-tokens';
import type { LinkRegistryPort } from '../../links/application/link-registry.port';
import type { LinkRepliesPort } from '../../links/application/link-replies.port';
import type { LinkStreamsPort } from '../../links/application/link-streams.port';
import { LINK_REGISTRY, LINK_REPLIES, LINK_STREAMS } from '../../links/links.di-tokens';
import { BotHomeLinkProcessor } from './bot-home-link.processor';
import { clientAddressOf } from './client-address.util';
import { CredentialsProcessor } from './credentials.processor';
import { decodeFrame } from './frame.util';
import { type AppendQueueLimits, type AppendRun, LinkAppendQueue } from './link-append-queue.util';
import { RelayEventsProcessor } from './relay-events.processor';
import { SessionSpawnProcessor } from './session-spawn.processor';
import { SocketRunnerLink } from './socket-runner-link.adapter';
import { TelegramLinkProcessor } from './telegram-link.processor';
import { refuseUpgrade } from './upgrade.util';
import { WhatsappLinkProcessor } from './whatsapp-link.processor';

/** The path a runner dials, under the API's global prefix and version. */
export const RUNNER_LINK_PATH = '/api/v1/relay/runner';

/** How long the runner has to say hello after the upgrade. */
export const HELLO_TIMEOUT_MS = 10_000;

/**
 * How often the control plane pings a runner. A link that has not answered the
 * previous ping by the next one is terminated: a TCP connection that died
 * without a close — a NAT that forgot it, a host that lost power — otherwise
 * stays registered, and browsers attach to a host that cannot hear them.
 */
export const LINK_PING_INTERVAL_MS = 15_000;

/**
 * The protocol's `LINK_MAX_FRAME_BYTES`, which says why every legitimate frame
 * fits; `ws` refuses a bigger one with 1009 before buffering it.
 */
export const MAX_RUNNER_FRAME_BYTES = LINK_MAX_FRAME_BYTES;

/**
 * A link's `events.append` queue (`LinkAppendQueue`). The numbers are batches,
 * and a batch is up to 256 events of up to 8 KB each, so the ceiling bounds a
 * link's queued appends in memory as well as in latency.
 */
export const APPEND_QUEUE_LIMITS: AppendQueueLimits = {
  /**
   * Waiting batches at which the socket stops being read. Everything on the
   * link pauses with it — heartbeats, PTY bytes, refusals — and that is the
   * point: a link the database cannot keep up with is overloaded as a whole,
   * and the runner's own bounded queue is where the rest should wait.
   */
  pauseAt: 64,
  resumeAt: 16,
  closeAt: 256,
  /**
   * A database that is stuck costs a reconnect rather than a socket held open
   * forever, and the keepalive, which cannot read a pong while paused, is not
   * what ends it.
   */
  maxPauseMs: 10_000,
  maxEventsPerAppend: 256,
};

/** "Try again later": the link is overloaded, not broken. */
const LINK_OVERLOADED = 1013;

/**
 * Oldest protocol this control plane still speaks. The window is N-2 minor
 * versions of the runner; with one protocol version in existence the
 * floor is that version, and this is the constant that moves when it is not.
 */
const MIN_SUPPORTED_PROTOCOL = PROTOCOL_VERSION;

/**
 * The server half of the runner link.
 *
 * The handshake is the boot assertion as a bearer, verified by the hosts module's
 * port exactly once per dial, because verifying burns the `jti`. A socket presenting
 * none is refused before the upgrade. An unpaired host still authenticates (its
 * uninstall must), and the handshake refuses it with `410`, the runner's cue to stop
 * dialling; one unpaired while connected is closed with `4410`
 * (`RUNNER_LINK_CLOSE_CODES`).
 *
 * The first frame after the upgrade must be `hello`; anything else, or nothing
 * within the timeout, closes the socket. A runner below `MIN_SUPPORTED_PROTOCOL` is
 * refused **with** `update_required` rather than dropped.
 */
@Injectable()
export class RunnerLinkGateway {
  /** Each link's `events.append` messages, applied in arrival order (see `LinkAppendQueue`). */
  private readonly appendQueues = new WeakMap<SocketRunnerLink, LinkAppendQueue>();

  private readonly logger = new Logger(RunnerLinkGateway.name);
  private readonly server = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_RUNNER_FRAME_BYTES,
  });

  constructor(
    @Inject(HOST_ASSERTION)
    private readonly assertions: HostAssertionPort,
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    private readonly events: RelayEventsProcessor,
    private readonly credentials: CredentialsProcessor,
    private readonly spawns: SessionSpawnProcessor,
    private readonly configService: ConfigService,
    @Inject(LINK_REPLIES)
    private readonly replies: LinkRepliesPort,
    private readonly whatsapp: WhatsappLinkProcessor,
    private readonly telegram: TelegramLinkProcessor,
    @Inject(LINK_STREAMS)
    private readonly streams: LinkStreamsPort,
    private readonly homes: BotHomeLinkProcessor,
    private readonly clock: Clock,
  ) {}

  async handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    if (!this.keyFingerprint) {
      // A runner pins what registration returned. Without a signing key there is
      // nothing to have returned, and advertising an empty pin would make the
      // runner's check either refuse everything or accept anything.
      refuseUpgrade(socket, 503, 'this control plane has no signing key configured');
      return;
    }
    const bearer = bearerOf(request.headers.authorization);
    if (!bearer || !this.assertions.recognises(bearer)) {
      refuseUpgrade(socket, 401, 'a runner presents its boot assertion as a bearer');
      return;
    }
    let hostId: HostId;
    let unpaired: boolean;
    try {
      ({ hostId, unpaired } = await this.assertions.verify(bearer));
    } catch (error) {
      // The port's refusal is its own 4xx problem. Anything else is the store
      // behind it failing, which says nothing about the credential: a 503 sends
      // the runner down its ladder, where a 401 would be logged on the host as
      // a key it should not trust.
      if (error instanceof AppError && error.getStatus() < 500) {
        refuseUpgrade(socket, 401, 'boot assertion rejected');
        return;
      }
      this.logger.error({
        message: 'a boot assertion could not be verified',
        error: loggedError(error),
      });
      refuseUpgrade(socket, 503, 'the control plane cannot verify assertions right now');
      return;
    }
    if (unpaired) {
      refuseUpgrade(
        socket,
        410,
        'this host was unpaired; pair it again from Add host',
        RUNNER_LINK_REFUSALS.UNPAIRED,
      );
      return;
    }
    // Read before the upgrade: the address the link came from is a fact about
    // this request, and the socket is handed over as soon as it is accepted.
    const address = clientAddressOf(request, this.trustedProxyHops);
    this.server.handleUpgrade(request, socket, head, (ws) => this.accept(ws, hostId, address));
  }

  private accept(ws: WebSocket, hostId: HostId, address: string | null): void {
    const timer = setTimeout(
      () => ws.close(RUNNER_LINK_CLOSE_CODES.HELLO_TIMEOUT, 'hello expected'),
      HELLO_TIMEOUT_MS,
    );
    ws.once('message', (data, isBinary) => {
      clearTimeout(timer);
      if (isBinary) {
        ws.close(RUNNER_LINK_CLOSE_CODES.HELLO_EXPECTED, 'hello expected');
        return;
      }
      const hello = helloSchema.safeParse(parseJson(data as Buffer));
      if (!hello.success) {
        // Where and why, never the values: a count alone left a host offline
        // with nothing to say which field of which session was refused.
        this.logger.warn({
          message: 'hello rejected',
          hostId,
          issues: hello.error.issues.length,
          problems: hello.error.issues
            .slice(0, 10)
            .map((issue) => `${issue.path.join('.')}: ${issue.code}`),
        });
        ws.close(RUNNER_LINK_CLOSE_CODES.HELLO_EXPECTED, 'hello expected');
        return;
      }
      const range = `this control plane speaks protocol ${MIN_SUPPORTED_PROTOCOL}..${PROTOCOL_VERSION}`;
      if (hello.data.protocol.max < MIN_SUPPORTED_PROTOCOL) {
        ws.send(JSON.stringify({ type: 'hint', kind: 'update_required', detail: range }));
        ws.close(RUNNER_LINK_CLOSE_CODES.PROTOCOL_MISMATCH, 'update required');
        return;
      }
      if (hello.data.protocol.min > PROTOCOL_VERSION) {
        // A runner newer than this control plane: nothing it can update to, so
        // it is told to wait rather than to update.
        ws.send(
          JSON.stringify({ type: 'hint', kind: 'blocked', retryAfterSeconds: 300, detail: range }),
        );
        ws.close(RUNNER_LINK_CLOSE_CODES.PROTOCOL_MISMATCH, 'protocol too new');
        return;
      }
      void this.open(ws, hostId, hello.data, address);
    });
    ws.on('error', (error) => {
      this.logger.warn({
        message: 'runner socket error before hello',
        hostId,
        error: loggedError(error),
      });
    });
  }

  private async open(
    ws: WebSocket,
    hostId: HostId,
    hello: ReturnType<typeof helloSchema.parse>,
    address: string | null,
  ): Promise<void> {
    const link = new SocketRunnerLink(
      hostId,
      hello.runId,
      this.links.nextEpoch(hostId),
      ws,
      this.clock.now().toDate(),
      // A runner newer than this control plane may name capabilities it has
      // never heard of; those are dropped, never a reason to refuse the link.
      knownCapabilities(hello.capabilities),
    );
    const replaced = this.links.register(link);
    if (replaced instanceof SocketRunnerLink) {
      // The same host again, faster than its old socket noticed: the newer link
      // wins, and the older one's browsers reconnect through the new epoch.
      replaced.close(RUNNER_LINK_CLOSE_CODES.REPLACED, 'replaced by a newer link');
    }

    let alive = true;
    /** On the monotonic clock, where zero is a reading like any other; null until the first ping. */
    let pingSentAt: number | null = null;
    const appends = new LinkAppendQueue(
      (run) => this.applyAppends(link, run),
      {
        pause: () => ws.pause(),
        resume: () => {
          // A pong that arrived while paused is read now; the next beat judges.
          alive = true;
          ws.resume();
        },
        overflow: (reason) => {
          this.logger.warn({
            message: 'runner link overloaded; closing so it resends later',
            hostId,
            reason,
          });
          // Read again so the close handshake can complete; the queue is already
          // disposed, so nothing more is applied.
          ws.resume();
          link.close(LINK_OVERLOADED, 'append queue overloaded; try again later');
        },
      },
      APPEND_QUEUE_LIMITS,
    );
    this.appendQueues.set(link, appends);

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        this.onBinary(link, data as Buffer);
        return;
      }
      void this.onControl(link, data as Buffer);
    });
    ws.on('pong', () => {
      alive = true;
      // The keepalive's own ping, timed: the "echo 41 ms" a host row shows.
      if (pingSentAt !== null) {
        link.roundTripMillis = Math.round(performance.now() - pingSentAt);
      }
    });
    const keepAlive = setInterval(() => {
      // A paused socket reads no pongs, so a missed one proves nothing while
      // the pause is on purpose. The queue's own maximum pause ends a link that
      // stays stuck.
      if (appends.paused) return;
      if (!alive) {
        this.logger.warn({ message: 'runner link missed a pong; terminating', hostId });
        ws.terminate();
        return;
      }
      alive = false;
      pingSentAt = performance.now();
      ws.ping();
    }, LINK_PING_INTERVAL_MS);
    keepAlive.unref();

    ws.on('close', (code, reason) => {
      clearInterval(keepAlive);
      appends.dispose();
      this.links.unregister(link);
      for (const sink of link.drainAttachments()) sink.closed('link_lost');
      this.logger.log({
        message: 'runner link down',
        hostId,
        epoch: link.epoch,
        code,
        reason: reason.toString(),
      });
    });
    ws.on('error', (error) => {
      this.logger.warn({ message: 'runner socket error', hostId, error: loggedError(error) });
    });

    // Parsed through the same schema the runner parses it with: what leaves this
    // process is what the shared package says leaves it.
    link.send(
      welcomeSchema.parse({
        type: 'welcome',
        protocol: PROTOCOL_VERSION,
        keyFingerprint: this.keyFingerprint,
        hostId,
        epoch: link.epoch,
      }),
    );
    await this.recordHello(link, hello, address);
  }

  /**
   * The hello's reconciliation is the only place owed launches and closes go
   * out again, lost panes are recorded stopped and terminal watches are sent
   * again, so one that fails must not leave the link up as if it had run: a
   * database blip would keep sessions `starting` until the next reconnect. The
   * link is closed with 1013, which the runner redials, and its next hello is
   * reconciled afresh. Never retried here: the snapshot is what the runner held
   * when it said hello, and a launch the failed attempt already sent may be
   * running by now, so a second pass over the same snapshot would record it
   * stopped.
   */
  private async recordHello(
    link: SocketRunnerLink,
    hello: ReturnType<typeof helloSchema.parse>,
    address: string | null,
  ): Promise<void> {
    try {
      await this.events.onHello(link, hello, link.connectedAt, address);
    } catch (error) {
      this.logger.error({
        message: 'hello could not be recorded; closing the link so the runner redials',
        hostId: link.hostId,
        error: loggedError(error),
      });
      link.close(LINK_OVERLOADED, 'hello could not be recorded; try again later');
    }
  }

  private onBinary(link: SocketRunnerLink, frame: Buffer): void {
    const decoded = decodeFrame(frame);
    if (!decoded) return;
    // A frame for an attachment that is already gone is dropped here: the
    // browser detached and the runner has not yet processed the detach.
    link.attachment(decoded.attachmentId)?.deliver(decoded.bytes);
  }

  private async onControl(link: SocketRunnerLink, data: Buffer): Promise<void> {
    const parsed = protocolMessageSchema.safeParse(parseJson(data));
    if (!parsed.success) {
      this.logger.warn({
        message: 'unparseable control frame from runner',
        hostId: link.hostId,
        problems: parsed.error.issues
          .slice(0, 10)
          .map((issue) => `${issue.path.join('.')}: ${issue.code}`),
      });
      return;
    }
    const message = parsed.data;
    if (message.type === 'events.append') {
      // In arrival order, coalesced, and bounded: see `LinkAppendQueue`.
      this.appendQueues.get(link)?.push(message);
      return;
    }
    return this.process(link, message);
  }

  /** One coalesced run of a link's batches; a failure is logged, never thrown. */
  private async applyAppends(link: SocketRunnerLink, run: AppendRun): Promise<void> {
    try {
      await this.events.onEventsAppend(link, run);
    } catch (error) {
      this.logger.error({
        message: 'a runner message could not be processed',
        hostId: link.hostId,
        type: 'events.append',
        batches: run.length,
        error: loggedError(error),
      });
    }
  }

  /** Dispatch one message; a failure is logged, never thrown, so a chain keeps going. */
  private async process(link: SocketRunnerLink, message: ProtocolMessage): Promise<void> {
    try {
      await this.dispatch(link, message);
    } catch (error) {
      this.logger.error({
        message: 'a runner message could not be processed',
        hostId: link.hostId,
        type: message.type,
        error: loggedError(error),
      });
    }
  }

  private async dispatch(link: SocketRunnerLink, message: ProtocolMessage): Promise<void> {
    switch (message.type) {
      case 'heartbeat':
        return this.events.onHeartbeat(link, message);
      case 'events.append':
        // Queued in `onControl`; never dispatched one by one.
        return;
      case 'fs.listing':
      case 'fs.found':
      case 'port.listing':
      case 'session.windows':
      case 'session.changes':
      case 'cloud.replied':
      case 'whatsapp.sent':
      case 'whatsapp.media':
      case 'telegram.sent':
      case 'shared.preview':
      case 'transcript.page':
      case 'host.diagnosis':
      case 'host.exec.result':
      case 'host.settings':
      case 'bot.home.written':
      case 'bot.computer.view':
      case 'bot.computer.file':
      case 'terminal.screen':
      case 'computer.screen':
      case 'browser.page':
        // Only ever an answer to a request this process is waiting on; a late
        // one (past its timeout) has nobody left to read it.
        if (!this.replies.settle(link.hostId, message)) {
          this.logger.warn({
            message: 'a listing arrived that nobody is waiting for',
            hostId: link.hostId,
          });
        }
        return;
      case 'bot.turn.output':
      case 'bot.turn.ended':
        // A bot turn's frames are its stream's; a late one has nobody to read it.
        if (!this.streams.deliver(link.hostId, message)) {
          this.logger.warn({
            message: 'a bot turn frame arrived that nobody is reading',
            hostId: link.hostId,
          });
        }
        return;
      case 'bot.tool.list':
      case 'bot.tool.call':
        // Asked by the turn's run: its stream serves it. A turn this process
        // no longer runs answers it ended, so the host's call does not hang.
        if (!this.streams.deliver(link.hostId, message)) {
          link.send({
            type: 'bot.tool.result',
            commandId: message.commandId,
            requestId: message.requestId,
            text: 'This turn is no longer running in Oppenheimer, so its tools cannot be called.',
            isError: true,
          });
        }
        return;
      case 'command.failed': {
        // A refusal of a request someone is waiting on is that waiter's, first.
        if (this.replies.settle(link.hostId, message)) return;
        if (this.streams.deliver(link.hostId, message)) return;
        // An attach's refusal is its browser's; any other is the session's.
        const sink = link.attachmentByCommand(message.commandId);
        if (sink) {
          sink.refused(message.code, message.detail);
          return;
        }
        return this.events.onCommandFailed(link, message);
      }
      case 'attachment.direct.answer':
      case 'attachment.direct.refused':
      case 'attachment.path':
        // The direct path's signalling is its browser's, by attachment.
        link.attachment(message.attachmentId)?.signal(message);
        return;
      case 'attachment.chat':
        // The chat view's entries (0.7) are the attachment's browser's.
        link.attachment(message.attachmentId)?.chat(message);
        return;
      case 'attachment.chat.image.data':
        // An image the attachment's browser asked for, for its chat view.
        link.attachment(message.attachmentId)?.chatImage?.(message);
        return;
      case 'attachment.history.page':
        // A watcher's scrollback is its attachment's browser's.
        link.attachment(message.attachmentId)?.history?.(message);
        return;
      case 'attachment.input.received':
        // What was typed so far is the browser's, which sends the rest again.
        link.attachment(message.attachmentId)?.inputReceived?.(message);
        return;
      case 'device.info':
        // Which device a device attachment shows; its frames follow.
        link.attachment(message.attachmentId)?.device?.(message);
        return;
      case 'port.opened':
      case 'desktop.opened':
        // A port's or a desktop's connection is up; its bytes may flow.
        link.attachment(message.attachmentId)?.opened?.();
        return;
      case 'desktop.pointer':
        // Where the host's pointer is, for the desktop's browser to draw.
        link.attachment(message.attachmentId)?.pointer?.(message);
        return;
      case 'attachment.credit':
        // The runner's credit for a port attachment's bytes it wrote to the
        // port: the one attachment kind whose bytes flow both ways in bulk.
        link.attachment(message.attachmentId)?.credit?.(message.bytes);
        return;
      case 'attachment.closed':
        link
          .attachment(message.attachmentId)
          ?.closed(message.reattach ? 'reattach' : 'runner_closed', message.reason);
        link.closeAttachment(message.attachmentId);
        return;
      case 'credentials.token':
        return this.credentials.onToken(link, message);
      case 'session.spawn':
        return this.spawns.onSpawn(link, message);
      case 'whatsapp.state':
        return this.whatsapp.onState(link, message);
      case 'whatsapp.messages':
        return this.whatsapp.onMessages(link, message);
      case 'whatsapp.chats':
        return this.whatsapp.onChats(link, message);
      case 'whatsapp.identities':
        return this.whatsapp.onIdentities(link, message);
      case 'telegram.state':
        return this.telegram.onState(link, message);
      case 'telegram.messages':
        return this.telegram.onMessages(link, message);
      case 'bot.home.backup':
        return this.homes.onBackup(link, message);
      case 'bot.job.ended':
        return this.homes.onJobEnded(link, message);
      case 'hello':
        // A second hello on an open link is a runner bug, not a reconnect.
        link.close(RUNNER_LINK_CLOSE_CODES.HELLO_EXPECTED, 'hello already received');
        return;
      default:
        // Every other type is control plane → runner; a runner sending one is
        // ignored rather than trusted.
        this.logger.warn({
          message: 'unexpected message from runner',
          hostId: link.hostId,
          type: message.type,
        });
    }
  }

  /** `TRUST_PROXY`: how many reverse-proxy hops to believe in `X-Forwarded-For`. */
  private get trustedProxyHops(): number {
    return this.configService.getOrThrow<number>('app.trustProxy');
  }

  /** The fingerprint registration handed every host, which the runner pins. */
  private get keyFingerprint(): string | null {
    const value = this.configService.get<string>('hosts.signingKeyFingerprint');
    return value && /^[0-9a-f]{64}$/.test(value) ? value : null;
  }
}

function bearerOf(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ', 2);
  return scheme?.toLowerCase() === 'bearer' && token ? token.trim() : null;
}

function parseJson(data: Buffer): unknown {
  try {
    return JSON.parse(data.toString('utf8'));
  } catch {
    return undefined;
  }
}
