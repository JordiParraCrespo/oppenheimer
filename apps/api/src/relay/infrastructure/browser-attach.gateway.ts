import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { canAccessRow, SCOPE_RESOLVER, type ScopeResolverPort } from '@oppenheimer/backend-authz';
import { CacheService } from '@oppenheimer/backend-cache';
import { AppError, loggedError } from '@oppenheimer/backend-core';
import {
  ATTACH_CLOSE_CODES,
  type AttachmentChatImageDataMessage,
  type AttachmentChatMessage,
  type AttachmentHistoryPageMessage,
  type AttachmentInputReceivedMessage,
  type AttachServerMessage,
  attachClientMessageSchema,
  type ChatImageRef,
} from '@oppenheimer/shared/protocol';

type AttachClosedReason = Extract<AttachServerMessage, { type: 'closed' }>['reason'];

/**
 * What judging a claim concludes: attach on the session's host, or close with
 * this reason and code. Asked at redemption and again on a timer while the
 * attachment is open.
 */
export type AttachVerdict =
  | { allowed: true; hostId: string }
  | { allowed: false; reason: AttachClosedReason; code: number };

import type { WebSocket } from 'ws';
import type { AbilityPort } from '../../auth/application/ability.port';
import type { CredentialOwnerPort } from '../../auth/application/credential-owner.port';
import { ABILITY, CREDENTIAL_OWNER } from '../../auth/auth.di-tokens';
import type { CredentialOwner } from '../../auth/domain/scope-context.types';
import type { FlagEvaluatorPort } from '../../feature-flags/application/flag-evaluator.port';
import { FLAG_EVALUATOR } from '../../feature-flags/feature-flags.di-tokens';
import type { HostAccessPort } from '../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../hosts/hosts.di-tokens';
import type {
  AttachmentClosedReason,
  AttachmentSignal,
  AttachmentSink,
  LinkRegistryPort,
  RunnerLink,
} from '../../links/application/link-registry.port';
import { LINK_REGISTRY } from '../../links/links.di-tokens';
import type { WorkspaceLookupPort } from '../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../organizations/organizations.di-tokens';
import type { SessionInteractionPort } from '../../sessions/application/activity/session-interaction.port';
import {
  type AttachTicket,
  attachTicketKey,
  type SessionLookupPort,
} from '../../sessions/application/session-lookup.port';
import type { SessionShareAdmissionPort } from '../../sessions/modules/sharing/application/session-share-admission.port';
import { SESSION_SHARE_ADMISSION } from '../../sessions/modules/sharing/sharing.di-tokens';
import { SESSION_INTERACTION, SESSION_LOOKUP } from '../../sessions/sessions.di-tokens';
import {
  attachmentCreditSender,
  CoalescingSender,
  clampCredit,
  RESIZE_RATE,
} from './coalescing-sender.util';
import { DeviceAttachment } from './device-attachment.util';
import { type DirectPathOffer, DirectPathSignalling } from './direct-path-signalling.util';
import { classifyTerminalInput } from './terminal-interaction.util';
import { type EarlyFrame, endSocket, TicketSocket, tellSocket } from './ticket-socket.util';

/** The path the console opens, the one `POST /sessions/{id}/attach-ticket` names. */
export const BROWSER_ATTACH_PATH = '/api/v1/relay/attach';

/** How long the relay waits for the browser's viewport before attaching anyway. */
export const VIEWPORT_TIMEOUT_MS = 2_000;

const DEFAULT_VIEWPORT = { cols: 80, rows: 24 };

/** Keystrokes larger than this are not keystrokes. */
const MAX_INPUT_BYTES = 64 * 1024;

/** The socket a browser may leave unread before its attachment is dropped. */
const BROWSER_MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

/**
 * How long a watcher's scrollback ask holds the next one back while its page
 * has not come: longer than the host takes to read and send one.
 */
const HISTORY_ASK_WAIT_MS = 15_000;

/** How many of a chat's images one browser may wait on at a time. */
const CHAT_IMAGES_IN_FLIGHT = 8;

/** How long an image that never came holds its place among them. */
const CHAT_IMAGE_WAIT_MS = 15_000;

/**
 * How often an open attachment is judged again, the way its ticket was. What
 * can end one — a grant revoked, a membership removed (Better Auth writes it
 * and raises no event), an account banned, a session stopped — is either not
 * an event at all or an outbox event that reaches one replica, while the
 * attachment lives in whichever process holds the socket. A timer on every
 * attachment bounds revocation to this interval on every replica, with no
 * pub/sub. Paired on purpose with `OWNER_RECHECK_MS` in
 * hosts/application/presence/host-presence.resolver.ts: both re-check on the same minute.
 */
export const REAUTHORIZE_INTERVAL_MS = 60_000;

/**
 * How often the relay pings an attach socket, terminal or device; one that has
 * not answered the previous ping by the next is terminated. The runner link's
 * `LINK_PING_INTERVAL_MS`, for the same reason: a peer that died without a
 * close is otherwise invisible until a write times out.
 */
export const ATTACH_PING_INTERVAL_MS = 15_000;

/**
 * What a runner names to be invited to a direct path: it answers offers,
 * and it proves itself on the channel. The console refuses a channel
 * whose host has not signed it, so a runner without the proof would only cost
 * the reader a negotiation that ends on the relay anyway.
 */
const DIRECT_PATH_CAPABILITIES = ['attachment.direct', 'attachment.direct.proof'] as const;

/**
 * The browser attach socket: one per attachment, unmultiplexed.
 *
 * The ticket travels in `Sec-WebSocket-Protocol` and is redeemed with a
 * read-and-delete, so a second socket presenting it is refused. What it authorised
 * is re-checked at redemption (session live, person still a workspace member through
 * `organizations/`' port, account allowed to act, host still usable), since sixty
 * seconds is long enough for any of it to change, and again every
 * `REAUTHORIZE_INTERVAL_MS`, so a revocation reaches a terminal already streaming.
 *
 * Every refusal after the handshake is **a message and a close code on an
 * established socket**, never a refused upgrade: a browser sees a refused upgrade
 * only as a 1006, which it takes for a dropped radio and retries. Only a request with
 * no ticket, or from an origin this API does not serve, is refused before the
 * upgrade; a browser this app serves sends neither.
 *
 * A host with no link gets the `host_offline` hint and a close, at redemption
 * and again when an open attachment's link is lost.
 */
@Injectable()
export class BrowserAttachGateway {
  /** `REAUTHORIZE_INTERVAL_MS`; a field only so a test can shorten it. */
  reauthorizeIntervalMs = REAUTHORIZE_INTERVAL_MS;
  /** `ATTACH_PING_INTERVAL_MS`; a field only so a test can shorten it. */
  pingIntervalMs = ATTACH_PING_INTERVAL_MS;
  private readonly logger = new Logger(BrowserAttachGateway.name);
  private readonly socket = new TicketSocket({
    name: 'attach',
    maxPayload: MAX_INPUT_BYTES,
    pingIntervalMs: () => this.pingIntervalMs,
    frontendUrl: () => this.configService.get<string>('app.frontendUrl'),
    logger: this.logger,
    redeem: (ws, ticket, early) => this.judge(ws, ticket, early),
  });

  constructor(
    private readonly cache: CacheService,
    @Inject(SESSION_SHARE_ADMISSION)
    private readonly shares: SessionShareAdmissionPort,
    @Inject(SESSION_LOOKUP)
    private readonly sessions: SessionLookupPort,
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    @Inject(WORKSPACE_LOOKUP)
    private readonly workspaces: WorkspaceLookupPort,
    private readonly configService: ConfigService,
    @Inject(SCOPE_RESOLVER)
    private readonly scopes: ScopeResolverPort,
    @Inject(HOST_ACCESS)
    private readonly hostAccess: HostAccessPort,
    @Inject(CREDENTIAL_OWNER)
    private readonly owners: CredentialOwnerPort,
    @Inject(ABILITY)
    private readonly abilities: AbilityPort,
    @Inject(FLAG_EVALUATOR)
    private readonly flags: FlagEvaluatorPort,
    @Optional()
    @Inject(SESSION_INTERACTION)
    private readonly interaction?: SessionInteractionPort,
  ) {}

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    return this.socket.handleUpgrade(request, socket, head);
  }

  private async judge(ws: WebSocket, ticket: string, early: EarlyFrame[]): Promise<void> {
    const claim = await this.cache.take(attachTicketKey(ticket));
    // A preview ticket shares this key space but buys one port through the
    // preview proxy, and it travels in a URL; it never opens a terminal here.
    if (!claim || (claim.target !== undefined && claim.target !== 'device')) {
      endSocket(ws, 'unauthorized', ATTACH_CLOSE_CODES.UNAUTHORIZED);
      return;
    }
    const verdict = await this.authorize(claim);
    if (!verdict.allowed) {
      endSocket(ws, verdict.reason, verdict.code);
      return;
    }
    const link = this.links.find(verdict.hostId);
    if (!link) {
      tellSocket(ws, { type: 'hint', kind: 'host_offline' });
      ws.close(ATTACH_CLOSE_CODES.HOST_OFFLINE, 'host offline');
      return;
    }
    // A browser that left while the ticket was judged has nothing to attach,
    // and its `close` has already fired: an attachment opened now would never
    // be detached.
    if (ws.readyState !== ws.OPEN) return;
    if (claim.target === 'device') {
      this.attachDevice(ws, claim, link, early);
      return;
    }
    new BrowserAttachment(
      ws,
      claim,
      link,
      {
        authorize: () => this.authorize(claim),
        everyMs: this.reauthorizeIntervalMs,
        logger: this.logger,
      },
      this.directPathFor(claim, link),
      this.chatFor(claim),
      this.interaction
        ? (bytes) => {
            const input = classifyTerminalInput(bytes);
            if (!input.human) return;
            void this.interaction
              ?.recordTerminalInput(claim.sessionId, input.submitted)
              .catch((error) =>
                this.logger.debug({
                  message: 'Failed to record terminal interaction',
                  sessionId: claim.sessionId,
                  error: loggedError(error),
                }),
              );
          }
        : undefined,
    ).start([...early]);
  }

  /**
   * A session's device screen instead of a terminal: only on a host whose
   * runner can stream one, and for a person the `session_device_preview`
   * flag is on for. Either refusal is a `refused` with the device catalog's
   * code, which the console shows as "no device" rather than retrying.
   */
  private attachDevice(
    ws: WebSocket,
    claim: AttachTicket,
    link: RunnerLink,
    early: EarlyFrame[],
  ): void {
    const enabled = this.flags.isEnabled('session_device_preview', {
      userId: claim.userId,
      organizationId: claim.organizationId,
    });
    if (!enabled || !link.capabilities.includes('device.screen')) {
      tellSocket(ws, {
        type: 'refused',
        code: 'DEV_001',
        detail: enabled ? "This session's host offers no device." : 'Device preview is off.',
      });
      ws.close(ATTACH_CLOSE_CODES.REFUSED, 'no device');
      return;
    }
    new DeviceAttachment(ws, claim, link, {
      authorize: () => this.authorize(claim),
      everyMs: this.reauthorizeIntervalMs,
      logger: this.logger,
    }).start([...early]);
  }

  /**
   * Whether this attachment's browser is handed the agent's transcript
   * entries for the chat view (0.7): for a person the `session_chat_view`
   * flag is on for. Through a share link that person is the sharer, whose
   * judgement the rest of the attachment already is; the transcript is what
   * the shared terminal draws, read another way, so a guest who may watch the
   * grid may read the chat. Otherwise the runner's `attachment.chat` is
   * dropped here.
   */
  private chatFor(claim: AttachTicket): boolean {
    return this.flags.isEnabled('session_chat_view', {
      userId: claim.userId,
      organizationId: claim.organizationId,
    });
  }

  /**
   * Whether this attachment may move to a direct path, the ICE servers
   * it gathers with and the host the browser pins the key of if so.
   * Only for a runner that can answer and prove itself, for a
   * person the `terminal_direct_path` flag is on for, and not through a share
   * link: its audience may be anyone, and a host's upload is somebody's home
   * connection. `null` keeps the attachment on the
   * relay, and the browser is never told it could have been otherwise.
   */
  private directPathFor(claim: AttachTicket, link: RunnerLink): DirectPathOffer | null {
    if (claim.share) return null;
    if (!DIRECT_PATH_CAPABILITIES.every((named) => link.capabilities.includes(named))) return null;
    const enabled = this.flags.isEnabled('terminal_direct_path', {
      userId: claim.userId,
      organizationId: claim.organizationId,
    });
    if (!enabled) return null;
    return {
      iceServers: this.configService.get<string[]>('relay.iceServers') ?? [],
      hostId: link.hostId,
    };
  }

  /**
   * Whether a share still lets this guest in, asked again on every re-check:
   * the share's own judgment as at mint (stopped, expired, no longer for this
   * guest, narrowed to watching under a typing ticket, or set again by
   * another member), the guest's account as it is now, and the sharer's
   * `update Session` on their current roles, since nobody signed in as them
   * mints these tickets. The rest of `authorize` is the sharer's judgement
   * as their own terminal's; this is everything a share adds to it.
   */
  private async shareRefusal(
    claim: AttachTicket,
    share: NonNullable<AttachTicket['share']>,
    sharer: CredentialOwner,
  ): Promise<AttachVerdict | null> {
    const viewer = await this.owners.findActiveOwner(share.viewerUserId);
    if (!viewer) return refuse('forbidden', ATTACH_CLOSE_CODES.FORBIDDEN);
    const admitted = await this.shares.shareAdmits(
      share.shareId,
      claim.sessionId,
      claim.userId,
      { userId: viewer.id, email: viewer.email, emailVerified: viewer.emailVerified },
      share.readOnly,
    );
    if (!admitted) return refuse('unauthorized', ATTACH_CLOSE_CODES.UNAUTHORIZED);
    const ability = await this.abilities.forRequest({
      user: { ...sharer },
      tenant: { organizationId: claim.organizationId },
    });
    const row = { id: claim.sessionId, organizationId: claim.organizationId };
    if (!canAccessRow(ability, 'update', 'Session', row)) {
      return refuse('forbidden', ATTACH_CLOSE_CODES.FORBIDDEN);
    }
    return null;
  }

  /**
   * Whether a claim still authorises an attachment. A lookup that throws is
   * thrown, never read as a refusal: at redemption that is a 1011 the console
   * retries, and on the timer it keeps the socket. Public because a preview
   * (`PreviewProxyGateway`) is judged by the same rule, at its redemption and
   * on the same interval.
   */
  async authorize(claim: AttachTicket): Promise<AttachVerdict> {
    const target = await this.sessions.findAttachTarget(claim.sessionId);
    if (!target || target.organizationId !== claim.organizationId) {
      return refuse('missing', ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE);
    }
    if (target.state === 'resolved')
      return refuse('resolved', ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE);
    if (target.state === 'stopped') return refuse('stopped', ATTACH_CLOSE_CODES.SESSION_STOPPED);
    if (!(await this.workspaces.isMember(claim.organizationId, claim.userId))) {
      return refuse('forbidden', ATTACH_CLOSE_CODES.FORBIDDEN);
    }
    // A banned or deactivated account holds no PTY, whatever its ticket says.
    const owner = await this.owners.findActiveOwner(claim.userId);
    if (!owner) {
      return refuse('forbidden', ATTACH_CLOSE_CODES.FORBIDDEN);
    }
    if (claim.share) {
      const refused = await this.shareRefusal(claim, claim.share, owner);
      if (refused) return refused;
    }
    // The same own-or-granted predicate a create asks, so a revoked grant or
    // an unpaired host ends the PTY. `isPlatformAdmin: false` is deliberate: a
    // superadmin who neither owns the host nor holds a grant on it gets no
    // shell on it through a ticket either.
    const scope = await this.scopes.resolve({
      userId: claim.userId,
      organizationId: claim.organizationId,
      isPlatformAdmin: false,
      hasFullAccess: false,
    });
    try {
      await this.hostAccess.assertUsable(scope, target.hostId);
    } catch (error) {
      // The port's refusal is its not-found problem; anything else is a fault.
      if (error instanceof AppError && error.getStatus() === 404) {
        return refuse('forbidden', ATTACH_CLOSE_CODES.FORBIDDEN);
      }
      throw error;
    }
    return { allowed: true, hostId: target.hostId };
  }
}

function refuse(reason: AttachClosedReason, code: number): AttachVerdict {
  return { allowed: false, reason, code };
}

/**
 * One browser's attachment to one window, from the attach to whichever side
 * closes first. It is the `AttachmentSink` the link delivers into, and the
 * translator from the browser's vocabulary to the link's.
 */
class BrowserAttachment implements AttachmentSink {
  private attachmentId: number | null = null;
  private readonly commandId = randomUUID();
  private viewportTimer: NodeJS.Timeout | null = null;
  private recheckTimer: NodeJS.Timeout | null = null;
  private rechecking = false;
  private attached = false;
  /** When the scrollback ask now in flight was sent; null while none is. */
  private historyAskedAt: number | null = null;
  /** When each chat image ask still waited on was sent, oldest first. */
  private chatImagesAskedAt: number[] = [];
  private finished = false;
  /** A read-only share's attachment: no input, and the host told so. */
  private readonly readOnly: boolean;
  /** The direct path's signalling, which this attachment only hands messages to. */
  private readonly directPath: DirectPathSignalling;
  /** This attachment's control frames onto the link, held to a rate. */
  private readonly credits: CoalescingSender<number>;
  private readonly resizes: CoalescingSender<{ cols: number; rows: number }>;

  constructor(
    private readonly ws: WebSocket,
    private readonly claim: AttachTicket,
    private readonly link: RunnerLink,
    /** The judgement the ticket passed, asked again every `everyMs`. */
    private readonly recheck: {
      authorize: () => Promise<AttachVerdict>;
      everyMs: number;
      logger: Logger;
    },
    /** `null`: this attachment stays on the relay. */
    direct: DirectPathOffer | null = null,
    /** Whether the runner's transcript entries reach this browser (`chatFor`). */
    private readonly chatView = false,
    /** Called after keystrokes are forwarded to the runner, to refresh the idle clock. */
    private readonly onInput?: (bytes: Buffer) => void,
  ) {
    this.readOnly = claim.share?.readOnly ?? false;
    this.directPath = new DirectPathSignalling(direct, link, (message) => this.tell(message));
    this.credits = attachmentCreditSender(link, () => this.attachmentId);
    this.resizes = new CoalescingSender({
      ...RESIZE_RATE,
      // The size the browser has now is the only one that matters.
      merge: (_pending, next) => next,
      send: ({ cols, rows }) => {
        if (this.attachmentId === null) return;
        this.link.send({
          type: 'session.resize',
          commandId: randomUUID(),
          sessionId: this.claim.sessionId,
          attachmentId: this.attachmentId,
          cols,
          rows,
        });
      },
    });
  }

  /** `early` is what the browser sent while its ticket was redeemed, in order. */
  start(early: readonly EarlyFrame[] = []): void {
    this.attachmentId = this.link.openAttachment(this, this.commandId);
    this.ws.on('message', (data, isBinary) => this.onBrowserMessage(data as Buffer, isBinary));
    this.ws.on('close', () => this.detach());
    // The attach carries the viewport so the pane is not resized a frame later;
    // a browser that never says its size gets a classic 80x24.
    this.viewportTimer = setTimeout(() => this.attach(DEFAULT_VIEWPORT), VIEWPORT_TIMEOUT_MS);
    // Unref'd: an open terminal's re-check is no reason to keep a process up.
    this.recheckTimer = setInterval(() => void this.reauthorize(), this.recheck.everyMs);
    this.recheckTimer.unref();
    for (const frame of early) this.onBrowserMessage(frame.data, frame.isBinary);
  }

  /**
   * Judge the claim again. A refusal ends the attachment the way redemption
   * would have: `closed` with the reason, the runner told to detach, then the
   * final code. A check that throws (a database blip) is logged and the socket
   * kept, so an outage does not drop every terminal at once.
   */
  private async reauthorize(): Promise<void> {
    if (this.finished || this.rechecking) return;
    this.rechecking = true;
    let verdict: AttachVerdict;
    try {
      verdict = await this.recheck.authorize();
    } catch (error) {
      this.recheck.logger.warn({
        message: 'could not re-check an open attachment; keeping it',
        sessionId: this.claim.sessionId,
        error: loggedError(error),
      });
      return;
    } finally {
      this.rechecking = false;
    }
    if (verdict.allowed || this.finished) return;
    this.tell({ type: 'closed', reason: verdict.reason });
    this.detach();
    this.ws.close(verdict.code, verdict.reason);
  }

  deliver(bytes: Uint8Array): void {
    if (this.keepsUp()) this.ws.send(bytes, { binary: true });
  }

  closed(reason: AttachmentClosedReason, detail?: string): void {
    if (this.finished) return;
    this.finished = true;
    if (reason === 'link_lost') {
      this.tell({ type: 'hint', kind: 'host_offline', ...(detail ? { detail } : {}) });
      this.ws.close(ATTACH_CLOSE_CODES.LINK_LOST, 'link lost');
      return;
    }
    this.ws.close(
      reason === 'reattach' ? ATTACH_CLOSE_CODES.REATTACH : ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE,
      detail ?? 'attachment closed',
    );
  }

  signal(message: AttachmentSignal): void {
    if (!this.finished) this.directPath.fromRunner(message);
  }

  chat(message: AttachmentChatMessage): void {
    if (!this.chatView || this.finished || !this.keepsUp()) return;
    this.tell({
      type: 'chat',
      ...(message.reset ? { reset: true } : {}),
      ...(message.history ? { history: message.history } : {}),
      ...(message.before !== undefined ? { before: message.before } : {}),
      ...(message.older ? { older: message.older } : {}),
      entries: message.entries,
      ...(message.commands ? { commands: message.commands } : {}),
    });
  }

  chatImage(message: AttachmentChatImageDataMessage): void {
    this.chatImagesAskedAt.shift();
    if (!this.chatView || this.finished || !this.keepsUp()) return;
    this.tell({
      type: 'chat.image.data',
      at: message.at,
      index: message.index,
      ...(message.agentId ? { agentId: message.agentId } : {}),
      ...(message.data ? { data: message.data } : {}),
    });
  }

  history(message: AttachmentHistoryPageMessage): void {
    this.historyAskedAt = null;
    if (this.finished || !this.keepsUp()) return;
    this.tell({
      type: 'history',
      text: message.text,
      ...(message.truncated ? { truncated: true } : {}),
      ...(message.failed ? { failed: true } : {}),
    });
  }

  inputReceived(message: AttachmentInputReceivedMessage): void {
    if (this.finished) return;
    this.tell({
      type: 'input.received',
      bytes: message.bytes,
      ...(message.resumed ? { resumed: true } : {}),
    });
  }

  /**
   * Whether the browser can take more: the socket is open and not too far
   * behind. A client that cannot keep up is disconnected, never allowed to
   * stall the relay.
   */
  private keepsUp(): boolean {
    if (this.ws.readyState !== this.ws.OPEN) return false;
    if (this.ws.bufferedAmount <= BROWSER_MAX_BUFFERED_BYTES) return true;
    this.ws.close(1008, 'slow consumer');
    return false;
  }

  refused(code: string, detail?: string): void {
    if (this.finished) return;
    this.finished = true;
    this.tell({ type: 'refused', code, ...(detail ? { detail } : {}) });
    if (this.attachmentId !== null) this.link.closeAttachment(this.attachmentId);
    this.ws.close(ATTACH_CLOSE_CODES.REFUSED, 'attach refused');
  }

  private onBrowserMessage(data: Buffer, isBinary: boolean): void {
    if (isBinary) {
      this.input(data);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.toString('utf8'));
    } catch {
      return;
    }
    const message = attachClientMessageSchema.safeParse(parsed);
    if (!message.success) return;
    switch (message.data.type) {
      case 'resize':
        // A watcher's resize is kept: tmux ignores its size for the window
        // (`ignore-size`) but still draws the watcher's own view at it.
        if (!this.attached) {
          this.attach(message.data);
        } else {
          this.resizes.push({ cols: message.data.cols, rows: message.data.rows });
        }
        return;
      case 'credit':
        // A watcher's credit is kept too: the window is per attachment, and
        // without it a read-only pane stalls after its first 256 KB.
        this.credits.push(clampCredit(message.data.bytes));
        return;
      case 'direct.offer':
      case 'direct.path':
        this.directPath.fromBrowser(message.data, this.attachmentId, this.attached);
        return;
      case 'chat.older':
        this.chatOlder(message.data.before);
        return;
      case 'chat.image':
        this.chatImageAsk(message.data);
        return;
      case 'history.ask':
        this.historyAsk(message.data.lines);
        return;
    }
  }

  /** Whether the host reads a watcher's scrollback (`attachment.history`). */
  private answersHistory(): boolean {
    return this.link.capabilities.includes('attachment.history');
  }

  /**
   * The reader scrolled back through the terminal and asks for its
   * scrollback: a watcher, whose wheel never reaches tmux. It reads what the
   * attachment already shows, so a share that lets someone watch lets them
   * scroll back too. A runner that does not answer is asked nothing.
   */
  private historyAsk(lines: number): void {
    if (!this.attached || this.attachmentId === null) return;
    if (!this.answersHistory()) return;
    // One ask in flight: a page is up to a frame and rides the host's link
    // ahead of its PTY frames, so a guest asking in a loop would starve the
    // owner's terminals. A page that never came frees the next ask in time.
    const now = Date.now();
    if (this.historyAskedAt !== null && now - this.historyAskedAt < HISTORY_ASK_WAIT_MS) return;
    this.historyAskedAt = now;
    this.link.send({ type: 'attachment.history', attachmentId: this.attachmentId, lines });
  }

  /**
   * The reader scrolled to the top of the chat and asks for the turns before
   * `before`: passed to a runner that sends its conversation tail first,
   * which is the only one that ever said where it starts. A browser the chat
   * is not for asks nothing of the host.
   */
  private chatOlder(before: number): void {
    if (!this.attached || this.attachmentId === null || !this.chatAsksOlder()) return;
    this.link.send({ type: 'attachment.chat.older', attachmentId: this.attachmentId, before });
  }

  /**
   * The chat draws an image its entries only name and asks for its preview:
   * passed to a runner that answers, for a browser the chat is for. At most
   * `CHAT_IMAGES_IN_FLIGHT` wait at once: each answer rides the host's link
   * ahead of its PTY frames, so a guest asking for hundreds would hold up the
   * owner's terminals. The console asks for fewer than that at a time.
   */
  private chatImageAsk(ref: ChatImageRef): void {
    if (!this.attached || this.attachmentId === null || !this.chatAsksImages()) return;
    const now = Date.now();
    this.chatImagesAskedAt = this.chatImagesAskedAt.filter((at) => now - at < CHAT_IMAGE_WAIT_MS);
    if (this.chatImagesAskedAt.length >= CHAT_IMAGES_IN_FLIGHT) return;
    this.chatImagesAskedAt.push(now);
    this.link.send({
      type: 'attachment.chat.image',
      attachmentId: this.attachmentId,
      at: ref.at,
      index: ref.index,
      ...(ref.agentId ? { agentId: ref.agentId } : {}),
    });
  }

  /** Whether this attachment's chat may name its images: `chatAsksOlder`'s rule, for `chatImages`. */
  private chatAsksImages(): boolean {
    return this.chatView && this.link.capabilities.includes('attachment.chat.image');
  }

  /**
   * Whether this attachment's chat can be sent tail first: it reaches the
   * browser, and the runner answers asks for older turns. The browser says
   * its own half on the resize that starts the attach (`chatTail`).
   */
  private chatAsksOlder(): boolean {
    return this.chatView && this.link.capabilities.includes('attachment.chat.older');
  }

  /**
   * Keystrokes are the attach socket's binary frames, copied onto the link as
   * binary frames under this attachment's id — the same frame layout the PTY's
   * output uses the other way. No JSON, no base64, no window lookup on the host:
   * the runner writes them to the PTY the id names (`session.input` is the
   * control plane's own path for a window nobody is watching).
   */
  private input(bytes: Buffer): void {
    if (!this.attached || this.attachmentId === null || bytes.byteLength === 0) return;
    // A read-only share watches. The host attached tmux read-only too;
    // this is the relay's half, so a runner that predates the flag still
    // never sees a keystroke from it.
    if (this.readOnly) return;
    this.link.sendBinary(this.attachmentId, bytes);
    this.onInput?.(bytes);
  }

  /**
   * The browser's `inputStream`, for a runner that says how much of one it
   * typed. A watcher types nothing, so there is nothing to say.
   */
  private countedInput(inputStream: string | undefined): string | undefined {
    if (this.readOnly || !this.link.capabilities.includes('attachment.input.received')) return;
    return inputStream;
  }

  private attach(viewport: {
    cols: number;
    rows: number;
    chatTail?: boolean;
    chatImages?: boolean;
    inputStream?: string;
  }): void {
    if (this.attached || this.finished || this.attachmentId === null) return;
    if (this.viewportTimer) clearTimeout(this.viewportTimer);
    this.attached = true;
    const inputStream = this.countedInput(viewport.inputStream);
    const sent = this.link.send({
      type: 'session.attach',
      commandId: this.commandId,
      sessionId: this.claim.sessionId,
      window: this.claim.window,
      attachmentId: this.attachmentId,
      cols: viewport.cols,
      rows: viewport.rows,
      ...(this.readOnly ? { readOnly: true } : {}),
      ...(viewport.chatTail && this.chatAsksOlder() ? { chatTail: true } : {}),
      ...(viewport.chatImages && this.chatAsksImages() ? { chatImages: true } : {}),
      ...(inputStream ? { inputStream } : {}),
    });
    if (!sent) {
      this.closed('link_lost');
      return;
    }
    this.tell({
      type: 'attached',
      window: this.claim.window,
      ...this.directPath.invitation(),
      ...(this.answersHistory() ? { history: true as const } : {}),
      ...(inputStream ? { input: true as const } : {}),
    });
  }

  private detach(): void {
    if (this.viewportTimer) clearTimeout(this.viewportTimer);
    if (this.recheckTimer) clearInterval(this.recheckTimer);
    this.credits.dispose();
    this.resizes.dispose();
    if (this.attachmentId === null) return;
    const id = this.attachmentId;
    this.attachmentId = null;
    // Whether or not the link is still there: freeing the id is local, and the
    // detach is only worth sending to a runner that heard the attach.
    if (this.link.attachment(id) === this) {
      this.link.closeAttachment(id);
      if (this.attached) {
        this.link.send({
          type: 'session.detach',
          commandId: randomUUID(),
          sessionId: this.claim.sessionId,
          attachmentId: id,
        });
      }
    }
    this.finished = true;
  }

  private tell(message: AttachServerMessage): void {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(message));
  }
}
