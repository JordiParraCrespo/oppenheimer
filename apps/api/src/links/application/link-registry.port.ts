import type { HostId, SessionId } from '@oppenheimer/shared';
import type {
  AttachmentChatImageDataMessage,
  AttachmentChatMessage,
  AttachmentDirectAnswerMessage,
  AttachmentDirectRefusedMessage,
  AttachmentHistoryPageMessage,
  AttachmentInputReceivedMessage,
  AttachmentPathMessage,
  DesktopPointerMessage,
  DeviceInfoMessage,
  ProtocolMessage,
  RunnerCapability,
} from '@oppenheimer/shared/protocol';

export interface AttachmentSink {
  /** One PTY read, bare bytes. */
  deliver(bytes: Uint8Array): void;
  /** The attachment ended from the runner's side, or the link went away. */
  closed(reason: AttachmentClosedReason, detail?: string): void;
  /** The runner refused the command that opened this attachment. */
  refused(code: string, detail?: string): void;
  /**
   * The runner's side of this attachment's direct path: its answer to the
   * browser's offer, its refusal, or the output offset the path moved at.
   */
  signal(message: AttachmentSignal): void;
  /**
   * Entries of the session's agent transcript for the chat view beside the
   * terminal (0.7), as the runner compacted them. Relayed, never read here.
   */
  chat(message: AttachmentChatMessage): void;
  /**
   * The preview of an image the chat view asked for
   * (`attachment.chat.image`). Relayed, never read here. Only a terminal
   * implements it.
   */
  chatImage?(message: AttachmentChatImageDataMessage): void;
  /**
   * The pane's scrollback a terminal attachment asked for
   * (`attachment.history`), as tmux holds it. Relayed, never read here. Only
   * a terminal implements it.
   */
  history?(message: AttachmentHistoryPageMessage): void;
  /**
   * How much of the browser's typing reached the terminal
   * (`attachment.input.received`), so it can send again what a lost
   * connection swallowed. Relayed, never read here. Only a terminal
   * implements it.
   */
  inputReceived?(message: AttachmentInputReceivedMessage): void;
  /**
   * Which device a device attachment shows (`device.info`), before its
   * frames. Only a device attachment implements it; a terminal never hears one.
   */
  device?(message: DeviceInfoMessage): void;
  /**
   * The runner connected a port attachment to its port (`port.opened`), or a
   * desktop attachment to the host's screen-sharing server (`desktop.opened`):
   * the attachment's bytes may flow. Only those two implement it.
   */
  opened?(): void;
  /**
   * Where the host's pointer is on a desktop attachment (`desktop.pointer`),
   * which the screen-sharing server does not say. Only a desktop implements it.
   */
  pointer?(message: DesktopPointerMessage): void;
  /**
   * The runner's credit for bytes it wrote to a port attachment's port: the
   * window this side sends under. Only a port attachment implements it.
   */
  credit?(bytes: number): void;
}

/** Whether a host can be asked for what a capability covers now: its link is up, and its runner names the capability. */
export type LinkReach = 'online' | 'offline' | 'unsupported';

/** What the runner says about an attachment's direct path. */
export type AttachmentSignal =
  | AttachmentDirectAnswerMessage
  | AttachmentDirectRefusedMessage
  | AttachmentPathMessage;

/** `reattach`: the runner closed this attachment and what it showed is still there. */
export type AttachmentClosedReason = 'link_lost' | 'runner_closed' | 'reattach';

/** A session command this link sent, remembered so a refusal of it can be recorded. */
export interface SentSessionCommand {
  type: string;
  sessionId: SessionId;
}

/**
 * A live runner link, as the rest of the control plane sees it: something a
 * control message or a PTY frame can be sent down, and a table of the
 * attachments open on it.
 *
 * The socket itself stays inside the relay module. What crosses this port is
 * already-shaped protocol messages (`@oppenheimer/shared/protocol`) and bytes,
 * which is what lets the dispatcher and the tests exist without `ws`.
 */
export interface RunnerLink {
  readonly hostId: HostId;
  /** The runner's process id for idempotency keys; new on every runner start. */
  readonly runId: string;
  /** Bumped per accepted link on this host; frames from an older epoch are dropped. */
  readonly epoch: number;
  /** What the runner's hello said it takes beyond its protocol version's baseline. */
  readonly capabilities: readonly RunnerCapability[];
  /**
   * Queue a control frame. It is the same union inbound frames are parsed with,
   * so what this process sends is what the shared package says it sends.
   * `false` when the socket is no longer writable.
   */
  send(message: ProtocolMessage): boolean;
  /** Queue a PTY frame for the runner: attachment id then bytes. */
  sendBinary(attachmentId: number, bytes: Uint8Array): boolean;
  /**
   * Take an attachment id on this link for `sink`, and remember which command
   * opened it so a `command.failed` for that command reaches the sink.
   */
  openAttachment(sink: AttachmentSink, commandId: string): number;
  /** Forget an attachment; the id is free once the runner has been told. */
  closeAttachment(attachmentId: number): void;
  attachment(attachmentId: number): AttachmentSink | undefined;
  /**
   * The last ping/pong round trip on this link, in milliseconds; absent until
   * the first pong. Measured by the process holding the socket, so it is
   * always the true one.
   */
  readonly roundTripMillis?: number | null;
  /** The number of attachments open; read by the tests. */
  readonly attachmentCount: number;
  /**
   * The session command this link sent under `commandId`, forgotten as it is
   * read: what a `command.failed` no attachment claims was a refusal of.
   */
  takeSessionCommand(commandId: string): SentSessionCommand | undefined;
  /**
   * Close the link with a code from `RUNNER_LINK_CLOSE_CODES`. What reaches for
   * this is a decision about the host — it was unpaired — not a transport
   * failure, which the socket reports on its own.
   */
  close(code: number, reason: string): void;
}

export interface LinkRegistryPort {
  /**
   * A host's link came up. Returns the link it replaces, if the host already
   * held one: the caller closes the older socket, so a runner restarting fast
   * never fights its own ghost for attachment ids.
   */
  register(link: RunnerLink): RunnerLink | undefined;
  /** A link went away. A no-op when a newer link has already replaced it. */
  unregister(link: RunnerLink): void;
  find(hostId: HostId): RunnerLink | undefined;
  /** Allocate the epoch for the next link a host presents. */
  nextEpoch(hostId: HostId): number;
}
