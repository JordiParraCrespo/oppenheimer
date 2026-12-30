import {
  ATTACH_CLOSE_CODES,
  type AttachClientMessage,
  type ChatImageRef,
} from '@oppenheimer/shared/protocol';
import type { ChatBatch } from '../chat/session-chat';
import type { ChatImageAnswer } from '../chat/session-chat-images';
import {
  openAttachSocket,
  readAttachMessage,
  reconnectDelay,
  type Schedule,
  type SocketFactory,
  timeoutSchedule,
  webSocketFactory,
} from './attach-socket';
import type { PeerFactory } from './direct-path';
import { PathSwitch, type RelayPath } from './path-switch';
import { type InputReceived, joined, type Typed, TypedKeys } from './typed-keys';

/**
 * Which way a terminal's bytes travel: the relay or a direct channel,
 * which the attach socket decides, or, where the shell reaches this machine's
 * runner, its local socket, which `LocalFirstSessionStream` decides.
 */
export type StreamPath = RelayPath | 'local';

/**
 * `offline` is the relay's `host_offline` on the attach socket (a hint, or
 * the close code): the session's host holds no link right now. The stream
 * keeps trying behind it, so it is a state rather than an end.
 */
export type StreamStatus = 'connecting' | 'live' | 'offline' | 'closed';

/**
 * Why a stream ended for good. `stopped` is the one the console acts on: the
 * session's tmux is gone and its checkouts are kept, so the pane gives way to
 * Restart rather than a reconnect ladder.
 */
export type StreamEnd =
  | 'stopped'
  | 'resolved'
  | 'missing'
  | 'unauthorized'
  | 'forbidden'
  | 'refused';

/**
 * The contract between the console and whatever is feeding a terminal.
 *
 * The wire: PTY bytes as binary WebSocket frames, control messages as JSON on
 * the same socket, the browser acking consumed bytes. This interface is that
 * shape with the socket left out, so the screen holds a stream and never a
 * socket.
 */
export interface SessionStream {
  /**
   * PTY output, as the bytes the socket carried. The listener calls `consumed`
   * once the terminal has drained the chunk — that is the credit 01 describes,
   * bytes the browser *consumed*, and it is what lets the runner resume a paused
   * pane. The returned function unsubscribes.
   */
  onData(listener: (chunk: Uint8Array | string, consumed: () => void) => void): () => void;
  /** The stream ended and no reconnect can change it; `onStatus` reports `closed` too. */
  onEnd(listener: (reason: StreamEnd) => void): () => void;
  /** Connection state, for the status line. The returned function unsubscribes. */
  onStatus(listener: (status: StreamStatus) => void): () => void;
  /**
   * Which path the bytes take, for whoever measures them; called with the
   * current one first. Optional: a stream with one path has nothing to say.
   */
  onPath?(listener: (path: StreamPath) => void): () => void;
  /**
   * The agent's transcript entries for the chat view (0.7), from a host that
   * follows it; a `reset` batch starts the history over, as every new
   * attachment's first one does. Optional: a stream that carries none, a
   * shared pane's, has nothing to say.
   */
  onChat?(listener: (batch: ChatBatch) => void): () => void;
  /**
   * Asks the host for the chat's turns before `before`, the offset the chat
   * holds its conversation from; they come as `onChat` batches marked
   * `older`. Optional, as `onChat` is.
   */
  askOlderChat?(before: number): void;
  /**
   * The preview of an image asked for with `askChatImage`: a JPEG in base64,
   * or no `data` when the host has none to show. Optional, as `onChat` is.
   */
  onChatImage?(listener: (image: ChatImageAnswer) => void): () => void;
  /** Asks the host for the preview of an image one of the chat's entries named. Optional, as `onChat` is. */
  askChatImage?(ref: ChatImageRef): void;
  /**
   * A page of the pane's scrollback asked for with `askHistory`: its lines
   * and its screen, with their colours, the screen's last. `truncated` says
   * its oldest lines were left out; `failed` that the host could not read
   * it. Optional, as `askHistory` is.
   */
  onHistory?(
    listener: (page: { text: string; truncated: boolean; failed: boolean }) => void,
  ): () => void;
  /**
   * Asks the host for up to `lines` lines of the pane's scrollback, for a
   * watcher whose wheel never reaches tmux; the page comes to `onHistory`.
   * Returns false, asking nothing, when the host cannot answer (an older
   * runner): no page is coming, and nothing failed. Optional: a stream whose
   * wheel scrolls the pane itself has no need.
   */
  askHistory?(lines: number): boolean;
  /** Keystrokes, already encoded by the terminal. */
  send(data: string): void;
  resize(cols: number, rows: number): void;
  /**
   * Skip the rest of the wait before the next reconnect and dial now: the
   * reader pressed Retry, the browser came back online, or the tab became
   * visible again. A dial already in flight goes on, and if it fails the next
   * one comes soon. Does nothing once the stream is live or has ended.
   */
  reconnectNow(): void;
  dispose(): void;
}

/** What the transport needs from the app: a fresh ticket per socket. */
export interface SessionStreamOptions {
  /**
   * Mint an attach ticket. Called on every (re)connect, never cached: a ticket
   * is single use and sixty seconds, so the moment to mint one is the moment a
   * socket is about to be opened with it.
   */
  issueTicket: () => Promise<{ ticket: string; url: string }>;
  /**
   * The API's origin, or empty for same-origin (the default: the dev server and
   * nginx both proxy `/api` so the session cookie rides along).
   */
  apiBaseUrl?: string;
  /** Injected in tests; `WebSocket` otherwise. */
  socketFactory?: SocketFactory;
  /** Injected in tests; `setTimeout` otherwise. */
  schedule?: Schedule;
  /**
   * Whether to take a direct path when the relay offers one: the
   * `terminal_direct_path` flag, read when the offer comes. Absent is never.
   */
  direct?: () => boolean;
  /** Injected in tests; `RTCPeerConnection` otherwise. */
  peerFactory?: PeerFactory;
}

/**
 * Close codes after which reconnecting cannot help: the answer would be the same.
 *
 * `UNAUTHORIZED` is deliberately not one of them. A ticket is single-use and
 * short-lived — the gateway *takes* it — so "this ticket did not resolve" is a
 * fact about the ticket, not about the session or the person: it is stale,
 * spent, or expired before the socket opened. Every attempt mints a fresh one,
 * so the ladder is exactly the remedy. Whether the person may attach at all is
 * decided at the mint, where a 401 does end the stream for good
 * ({@link endOfMintFailure}).
 *
 * Listing it here stranded the terminal: the status went to `closed`
 * ("Disconnected"), which draws no recovery alert — only `forbidden` and
 * `refused` do — and the status bar offers Retry only while connecting or
 * offline. The pane became a dead canvas that nothing but a page reload could
 * revive, which reads as a terminal that has stopped scrolling.
 */
const FINAL_CLOSE_CODES = new Map<number, StreamEnd>([
  [ATTACH_CLOSE_CODES.FORBIDDEN, 'forbidden'],
  [ATTACH_CLOSE_CODES.SESSION_UNAVAILABLE, 'resolved'],
  [ATTACH_CLOSE_CODES.SESSION_STOPPED, 'stopped'],
  [ATTACH_CLOSE_CODES.REFUSED, 'refused'],
]);

/**
 * How a failed ticket mint ends. A problem status the API named is a fact about
 * the session or the person and is final; anything else — the API unreachable,
 * a 5xx, a hung request — is the ladder's. `host_offline` is never said here:
 * only the attach socket may say it, and a mint that failed has no socket.
 */
function endOfMintFailure(error: unknown): StreamEnd | null {
  const status = (error as { status?: unknown } | null)?.status;
  switch (status) {
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'missing';
    case 409:
      // The ticket handler refuses a resolved session with 409.
      return 'resolved';
    default:
      return null;
  }
}

/** How long an attachment holds before the host's closing it is no longer a pattern. */
const SETTLED_MS = 10_000;

type DataListener = (chunk: Uint8Array | string, consumed: () => void) => void;

/**
 * The real transport: one attach socket per stream, reconnected through the
 * ladder with a fresh ticket each time, and an epoch counter so a frame or
 * callback from a replaced socket is dropped.
 *
 * Output is delivered as raw bytes and the terminal decodes them, which keeps a
 * multi-byte character straddling two PTY reads whole. The viewport is sent
 * before the relay dispatches the attach, so the pane is not resized a frame
 * later; a resize that arrives before the socket opens waits for it.
 *
 * Constructing one dials; the hook that owns it disposes it with the terminal.
 */
export class AttachSessionStream implements SessionStream {
  private readonly dataListeners = new Set<DataListener>();
  private readonly statusListeners = new Set<(status: StreamStatus) => void>();
  private readonly endListeners = new Set<(reason: StreamEnd) => void>();
  private readonly chatListeners = new Set<(batch: ChatBatch) => void>();
  private readonly chatImageListeners = new Set<(image: ChatImageAnswer) => void>();
  /** Whether the host reads a watcher's scrollback; said on each `attached`. */
  private answersHistory = false;
  private readonly historyListeners = new Set<
    (page: { text: string; truncated: boolean; failed: boolean }) => void
  >();
  private readonly socketFactory: SocketFactory;
  private readonly schedule: Schedule;
  private readonly encoder = new TextEncoder();

  private status: StreamStatus = 'connecting';
  private disposed = false;
  private epoch = 0;
  private socket: WebSocket | null = null;
  private attached = false;
  /** Attached, and the host has said what it has of the typing: keys go straight out. */
  private typing = false;
  /** The host counts the typing, so it can say what a lost path swallowed. */
  private counted = false;
  /** What was typed and may not have reached the host. */
  private readonly keys = new TypedKeys();
  private attempt = 0;
  /** When the host took this attachment, and how many it closed soon after in a row. */
  private liveAt = 0;
  private closedEarly = 0;
  private cancelRetry: (() => void) | null = null;
  /** Between a failed dial and the next one, when `reconnectNow` dials. */
  private waiting = false;
  private viewport: { cols: number; rows: number } | null = null;
  /** The reason a `closed` control frame named, read back when the close follows. */
  private closedReason: StreamEnd | null = null;
  /** Which way the bytes go: the relay, or a direct channel. */
  private readonly paths: PathSwitch;

  constructor(private readonly options: SessionStreamOptions) {
    this.socketFactory = options.socketFactory ?? webSocketFactory;
    this.schedule = options.schedule ?? timeoutSchedule;
    this.paths = new PathSwitch({
      want: options.direct,
      peerFactory: options.peerFactory,
      schedule: this.schedule,
      tell: (message) => this.tell(message),
      deliver: (bytes) => this.emit(bytes, this.epoch),
      lost: () => this.redial(),
    });
    void this.connect();
  }

  onData(listener: DataListener): () => void {
    this.dataListeners.add(listener);
    return () => this.dataListeners.delete(listener);
  }

  onStatus(listener: (status: StreamStatus) => void): () => void {
    // The current state first, so a subscriber never waits for a change to
    // learn where things stand.
    listener(this.status);
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  onPath(listener: (path: StreamPath) => void): () => void {
    return this.paths.onPath(listener);
  }

  onChat(listener: (batch: ChatBatch) => void): () => void {
    this.chatListeners.add(listener);
    return () => this.chatListeners.delete(listener);
  }

  onChatImage(listener: (image: ChatImageAnswer) => void): () => void {
    this.chatImageListeners.add(listener);
    return () => this.chatImageListeners.delete(listener);
  }

  onEnd(listener: (reason: StreamEnd) => void): () => void {
    this.endListeners.add(listener);
    return () => this.endListeners.delete(listener);
  }

  send(data: string): void {
    if (this.disposed || data.length === 0) return;
    const typed = this.keys.typed(data, this.encoder.encode(data));
    if (this.typing && this.socket?.readyState === WebSocket.OPEN) {
      for (const frame of typed) this.type([frame], this.socket);
    } else this.keys.hold(typed);
  }

  private type(frame: Typed[], socket: WebSocket): void {
    if (frame.length === 0) return;
    const bytes = joined(frame);
    if (bytes.byteLength > 0) this.paths.send(bytes, (onRelay) => socket.send(onRelay));
    this.keys.record(frame);
  }

  /** The host took this attachment: what it has not got of the typing goes first. */
  private resumeTyping(received: InputReceived | null): void {
    const socket = this.socket;
    if (this.typing || socket?.readyState !== WebSocket.OPEN) return;
    this.keys.resume(received);
    this.catchUp(socket, this.epoch);
  }

  /** Types what is waiting, in order; keys typed meanwhile wait behind it. */
  private catchUp(socket: WebSocket, thisEpoch: number): void {
    let wait = this.keys.nextIn();
    while (wait === 0) {
      this.type(this.keys.take(), socket);
      wait = this.keys.nextIn();
    }
    if (wait === null) {
      this.typing = true;
      return;
    }
    this.schedule(() => {
      // A connection lost meanwhile leaves the rest waiting for the next one.
      if (thisEpoch !== this.epoch || socket.readyState !== WebSocket.OPEN) return;
      this.type(this.keys.take(), socket);
      this.catchUp(socket, thisEpoch);
    }, wait);
  }

  /**
   * A direct path ended under the terminal, with keys on it that may not have
   * arrived. A new attachment is what asks the host, so it dials one; with
   * nothing sent, or a host that does not count, the relay carries on.
   */
  private redial(): void {
    if (this.disposed || !this.attached || !this.counted || !this.keys.unsure) return;
    const old = this.socket;
    void this.connect();
    old?.close(1000, 'direct path lost');
  }

  askOlderChat(before: number): void {
    this.tell({ type: 'chat.older', before });
  }

  askChatImage(ref: ChatImageRef): void {
    this.tell({ type: 'chat.image', ...ref });
  }

  onHistory(
    listener: (page: { text: string; truncated: boolean; failed: boolean }) => void,
  ): () => void {
    this.historyListeners.add(listener);
    return () => this.historyListeners.delete(listener);
  }

  askHistory(lines: number): boolean {
    if (!this.answersHistory) return false;
    this.tell({ type: 'history.ask', lines });
    return true;
  }

  resize(cols: number, rows: number): void {
    if (cols < 1 || rows < 1) return;
    this.viewport = { cols, rows };
    this.tell({
      type: 'resize',
      cols,
      rows,
      chatTail: true,
      chatImages: true,
      inputStream: this.keys.stream,
    });
  }

  reconnectNow(): void {
    if (this.disposed) return;
    // A fresh start: the reader or the network said now, so the next failure
    // waits the ladder's first step rather than its thirty seconds. So does
    // that of a dial in flight, which left before they said it.
    this.attempt = 0;
    if (!this.waiting) return;
    this.cancelRetry?.();
    this.waiting = false;
    void this.connect();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.epoch += 1;
    this.cancelRetry?.();
    this.dataListeners.clear();
    this.endListeners.clear();
    this.chatListeners.clear();
    this.chatImageListeners.clear();
    this.historyListeners.clear();
    this.paths.dispose();
    this.keys.clear();
    const open = this.socket;
    this.socket = null;
    if (open && (open.readyState === WebSocket.OPEN || open.readyState === WebSocket.CONNECTING)) {
      open.close(1000, 'terminal closed');
    }
    this.setStatus('closed');
    this.statusListeners.clear();
  }

  /** Hands a chunk to the terminal; the credit goes back on the socket once it drains it. */
  private emit(bytes: Uint8Array, thisEpoch: number): void {
    let credited = false;
    const consumed = () => {
      if (credited || thisEpoch !== this.epoch || !this.attached) return;
      credited = true;
      this.tell({ type: 'credit', bytes: bytes.byteLength });
    };
    for (const listener of this.dataListeners) listener(bytes, consumed);
  }

  private setStatus(next: StreamStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) listener(next);
  }

  /** Over for good: say why, then say closed, and never dial again. */
  private end(reason: StreamEnd): void {
    this.keys.clear();
    this.cancelRetry?.();
    this.waiting = false;
    for (const listener of this.endListeners) listener(reason);
    this.setStatus('closed');
  }

  private tell(message: AttachClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private retry(after: StreamStatus): void {
    if (this.disposed) return;
    this.setStatus(after);
    const wait = reconnectDelay(this.attempt);
    this.attempt += 1;
    this.waiting = true;
    this.cancelRetry = this.schedule(() => {
      this.waiting = false;
      void this.connect();
    }, wait);
  }

  private async connect(): Promise<void> {
    if (this.disposed) return;
    const thisEpoch = ++this.epoch;
    this.keys.away();
    this.attached = false;
    this.typing = false;
    this.closedReason = null;
    this.paths.reset();
    let ticket: { ticket: string; url: string };
    try {
      ticket = await this.options.issueTicket();
    } catch (error) {
      if (this.disposed || thisEpoch !== this.epoch) return;
      const final = endOfMintFailure(error);
      if (final) {
        this.end(final);
        return;
      }
      // The API could not be reached or answered with something that is not
      // an answer about this session: the ladder decides how soon to ask again.
      this.retry('connecting');
      return;
    }
    if (this.disposed || thisEpoch !== this.epoch) return;

    const ws = openAttachSocket(this.socketFactory, ticket, this.options.apiBaseUrl);
    this.socket = ws;

    ws.onopen = () => {
      if (thisEpoch !== this.epoch) return;
      // `chatTail`: this stream can ask for a chat's older turns
      // (`askOlderChat`), so its host may send the conversation tail first.
      // `chatImages`: and for its images (`askChatImage`), so it may name them.
      if (this.viewport) this.resize(this.viewport.cols, this.viewport.rows);
    };
    ws.onmessage = (event: MessageEvent) => {
      if (thisEpoch !== this.epoch) return;
      if (typeof event.data === 'string') {
        this.onControl(event.data);
        return;
      }
      const bytes = new Uint8Array(event.data as ArrayBuffer);
      if (bytes.byteLength === 0) return;
      // The credit is the terminal's to give, once it has drained the chunk;
      // a socket that has since been replaced gives none.
      this.emit(bytes, thisEpoch);
      // Counted after it is drawn: a direct path's held output follows it.
      this.paths.relayDelivered(bytes.byteLength);
    };
    ws.onclose = (event: CloseEvent) => {
      if (thisEpoch !== this.epoch) return;
      this.socket = null;
      this.keys.away();
      this.attached = false;
      this.typing = false;
      this.paths.reset();
      if (this.disposed) return;
      const final = this.closedReason ?? FINAL_CLOSE_CODES.get(event.code);
      if (final) {
        this.end(final);
        return;
      }
      if (event.code === ATTACH_CLOSE_CODES.REATTACH) {
        // One that is closed again each time it opens waits longer each time.
        this.closedEarly = Date.now() - this.liveAt < SETTLED_MS ? this.closedEarly + 1 : 0;
        this.attempt = this.closedEarly;
      }
      // Host offline, link lost, a relay restart, a dropped radio: the ladder.
      this.retry(event.code === ATTACH_CLOSE_CODES.HOST_OFFLINE ? 'offline' : 'connecting');
    };
    ws.onerror = () => {
      // `onclose` follows every error and carries the code; nothing to do here.
    };
  }

  private onControl(raw: string): void {
    const message = readAttachMessage(raw);
    if (!message) return;
    switch (message.type) {
      case 'attached':
        this.attached = true;
        this.answersHistory = message.history === true;
        this.attempt = 0;
        this.liveAt = Date.now();
        this.setStatus('live');
        // A host that counts says what it has first (`input.received`).
        this.counted = message.input === true;
        if (!this.counted) this.resumeTyping(null);
        if (message.direct) this.paths.invited(message.direct.iceServers, message.direct.hostId);
        return;
      case 'direct.answer':
      case 'direct.path':
      case 'direct.unavailable':
        this.paths.control(message);
        return;
      case 'hint':
        if (message.kind === 'host_offline') this.setStatus('offline');
        return;
      case 'refused':
        this.closedReason = 'refused';
        return;
      case 'closed':
        this.closedReason = message.reason;
        return;
      case 'input.received':
        this.resumeTyping(message);
        return;
      case 'chat':
        for (const listener of this.chatListeners) listener(message);
        return;
      case 'chat.image.data':
        for (const listener of this.chatImageListeners) listener(message);
        return;
      case 'history': {
        const page = {
          text: message.text,
          truncated: message.truncated ?? false,
          failed: message.failed ?? false,
        };
        for (const listener of this.historyListeners) listener(page);
        return;
      }
    }
  }
}
