import type { AnswerSessionDecisionDto } from '@oppenheimer/shared/schemas/session-decision';
import type { PutSessionShareDto } from '@oppenheimer/shared/schemas/session-share';
import { inject, injectable, optional } from 'inversify';
import { CONSUMER_CONFIG } from '../../config';
import { TOKENS } from '../../di/tokens';
import type { CloudChatFeed, PendingCloudReply } from './chat/cloud-chat-feed';
import type { SessionChat } from './chat/session-chat';
import type {
  AttachTicket,
  ClosedSessionsPage,
  CreateSessionInput,
  OpenedSessionWindow,
  OpenSessionWindowInput,
  PrepareSessionInput,
  SessionAttachment,
  SessionEntity,
  SessionPorts,
  SessionPreview,
  SessionShare,
  SessionWindow,
  SessionWindows,
  SharedSession,
  StartCloudSessionInput,
} from './session.entity';
import type { AttentionBucket } from './session-attention';
import { deriveSessionStartProgress, type SessionStartProgress } from './session-steps';
import type { SessionsRepository } from './sessions.repository';
import type { DeviceStream } from './stream/device-stream';
import { LocalFirstSessionStream, type LocalTerminals } from './stream/local-first-stream';
import { AttachSessionStream, type SessionStream } from './stream/session-stream';

@injectable()
export class SessionsService {
  constructor(
    @inject(TOKENS.SessionsRepository)
    private readonly repository: SessionsRepository,
    @inject(TOKENS.ApiBaseUrl)
    @optional()
    private readonly apiBaseUrl: string = '',
    @inject(TOKENS.LocalTerminals)
    @optional()
    private readonly localTerminals?: LocalTerminals,
  ) {}

  findAll(): Promise<SessionEntity[]> {
    return this.repository.findAll();
  }

  findClosedPage(filter: {
    q?: string;
    unassigned?: boolean;
    cursor?: string;
  }): Promise<ClosedSessionsPage> {
    return this.repository.findClosedPage(filter);
  }

  findById(id: string): Promise<SessionEntity> {
    return this.repository.findById(id);
  }

  /**
   * How a session's start is going, as the host reported it. `failed` is the
   * row's lifecycle, which can run a read ahead of the log's reason.
   */
  async startProgress(id: string, { failed }: { failed: boolean }): Promise<SessionStartProgress> {
    return deriveSessionStartProgress(await this.repository.findStartLog(id), { failed });
  }

  create(input: CreateSessionInput, idempotencyKey: string): Promise<SessionEntity> {
    return this.repository.create(input, idempotencyKey);
  }

  startCloud(input: StartCloudSessionInput, idempotencyKey: string): Promise<SessionEntity> {
    return this.repository.startCloud(input, idempotencyKey);
  }

  prepare(input: PrepareSessionInput): Promise<string[]> {
    return this.repository.prepare(input);
  }

  rename(id: string, name: string): Promise<SessionEntity> {
    return this.repository.rename(id, name);
  }

  setHidden(id: string, hidden: boolean): Promise<SessionEntity> {
    return this.repository.setHidden(id, hidden);
  }

  setMuted(id: string, muted: boolean): Promise<SessionEntity> {
    return this.repository.setMuted(id, muted);
  }

  recordAttention(
    id: string,
    spanId: string,
    buckets: AttentionBucket[],
    keepalive?: boolean,
  ): Promise<void> {
    return this.repository.recordAttention(id, spanId, buckets, keepalive);
  }

  acknowledgeReport(id: string): Promise<SessionEntity> {
    return this.repository.acknowledgeReport(id);
  }

  move(id: string, projectId: string): Promise<SessionEntity> {
    return this.repository.move(id, projectId);
  }

  answerDecision(id: string, answer: AnswerSessionDecisionDto): Promise<SessionEntity> {
    return this.repository.answerDecision(id, answer);
  }

  restart(id: string): Promise<SessionEntity> {
    return this.repository.restart(id);
  }

  retry(id: string): Promise<SessionEntity> {
    return this.repository.retry(id);
  }

  close(id: string, acceptUnpushedWork = false): Promise<SessionEntity> {
    return this.repository.close(id, acceptUnpushedWork);
  }

  issueAttachTicket(id: string, window = 0): Promise<AttachTicket> {
    return this.repository.issueAttachTicket(id, window);
  }

  /**
   * A Claude Code cloud session's chat, kept current in `chat` from what its
   * hook sent, with the chat's composer sending replies; started and stopped
   * by the caller (`CloudChatFeed.start`). The feed's code loads with the
   * first cloud chat opened, not with the console.
   */
  async openCloudChat(
    id: string,
    chat: SessionChat,
    callbacks: {
      onPending: (pending: readonly PendingCloudReply[]) => void;
      onReplyFailed: (error: unknown) => void;
    },
  ): Promise<CloudChatFeed> {
    // Loaded with the first cloud chat opened, not with the console.
    const { CloudChatFeed } = await import('./chat/cloud-chat-feed');
    const source = {
      read: (from: number | null) => this.repository.findCloudChat(id, from),
      reply: (text: string) => this.repository.sendCloudReply(id, text),
    };
    return new CloudChatFeed(source, chat, {
      everyMs: CONSUMER_CONFIG.cloudChat.readEveryMs,
      ...callbacks,
    });
  }

  /** A key for the workspace's cloud sessions' chat hooks; its secret is seen once. */
  createCloudChatKey(organizationId: string): Promise<string> {
    return this.repository.createCloudChatKey(organizationId);
  }

  /** The ports the session's processes listen on, for its Browser tab. */
  findPorts(id: string): Promise<SessionPorts> {
    return this.repository.findPorts(id);
  }

  /** The session's terminal windows, for its Terminal tab: window 0 the agent, the rest shells. */
  listWindows(id: string): Promise<SessionWindows> {
    return this.repository.listWindows(id);
  }

  /**
   * Opens a plain shell in the session's worktree, or with `agent` a second
   * coding agent there, started as `input` says; stream it with
   * `openStream(id, window.index)`.
   */
  openWindow(id: string, input?: OpenSessionWindowInput): Promise<OpenedSessionWindow> {
    return this.repository.openWindow(id, input);
  }

  /** Closes one of the session's shells, and answers with the windows left. */
  closeWindow(id: string, window: number): Promise<SessionWindow[]> {
    return this.repository.closeWindow(id, window);
  }

  /** Where one of the session's ports opens, framed by the Browser tab or in a tab of its own. */
  openPreview(
    id: string,
    preview: { port: number; path?: string; embed: boolean },
  ): Promise<SessionPreview> {
    return this.repository.openPreview(id, preview);
  }

  uploadAttachment(file: Blob): Promise<SessionAttachment> {
    return this.repository.uploadAttachment(file);
  }

  pasteFile(id: string, file: Blob, window = 0): Promise<void> {
    return this.repository.pasteFile(id, file, window);
  }

  findShare(id: string): Promise<SessionShare | null> {
    return this.repository.findShare(id);
  }

  putShare(id: string, input: PutSessionShareDto): Promise<SessionShare> {
    return this.repository.putShare(id, input);
  }

  setSharePeople(id: string, people: string[]): Promise<SessionShare> {
    return this.repository.setSharePeople(id, people);
  }

  stopShare(id: string): Promise<void> {
    return this.repository.stopShare(id);
  }

  findSharedSession(slug: string): Promise<SharedSession> {
    return this.repository.findSharedSession(slug);
  }

  /**
   * A shared terminal, live: the same socket and ladder as a member's, with
   * each ticket minted through the share. A `read` share's stream is the same
   * stream; the relay and the host are what keep its keystrokes out.
   */
  openSharedStream(slug: string): SessionStream {
    return new AttachSessionStream({
      apiBaseUrl: this.apiBaseUrl,
      issueTicket: () => this.repository.issueSharedAttachTicket(slug),
    });
  }

  /**
   * The session's device, live: its screen as JPEG frames and the reader's
   * taps and keys back, over the attach socket with a device ticket. The
   * browser never names a device; the host gives the session its own.
   * Loaded on demand: a reader who never opens the pane never downloads it.
   */
  async openDeviceStream(id: string): Promise<DeviceStream> {
    const { AttachDeviceStream } = await import('./stream/device-stream');
    return new AttachDeviceStream({
      apiBaseUrl: this.apiBaseUrl,
      issueTicket: () => this.repository.issueAttachTicket(id, 0, 'device'),
    });
  }

  /**
   * One window's terminal, live: the attach socket, its reconnect ladder, a
   * fresh ticket per dial and the byte credit. Nothing is opened until this is
   * called, and `dispose()` closes it; the platform only renders what it
   * delivers. `direct` says whether to take a direct path when the relay offers
   * one; it is asked at each offer.
   */
  openStream(id: string, window = 0, options: { direct?: () => boolean } = {}): SessionStream {
    const remote = () =>
      new AttachSessionStream({
        apiBaseUrl: this.apiBaseUrl,
        issueTicket: () => this.issueAttachTicket(id, window),
        direct: options.direct,
      });
    // Where the shell can reach this machine's runner, a session on it skips the network.
    return this.localTerminals
      ? new LocalFirstSessionStream(this.localTerminals, id, window, remote)
      : remote();
  }
}
