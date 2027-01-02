import type {
  CloudChatSource,
  CloudReplyDelivery,
  OrganizationId,
  SessionId,
} from '@oppenheimer/shared';

/** A line of a cloud session's transcript, numbered from 0. */
export interface CloudChatLine {
  seq: number;
  line: string;
}

/** What a person typed in a cloud session's chat. */
export interface CloudChatReply {
  id: string;
  authorId: string | null;
  text: string;
  createdAt: Date;
  /** When it reached the agent, by either way; null while it waits. */
  collectedAt: Date | null;
  /** Which way it reached the agent; null exactly while it waits. */
  deliveredVia: CloudReplyDelivery | null;
}

/** An event of a session's log on claude.ai, as the browser extension read it. */
export interface CloudChatEvent {
  /** The id claude.ai gave it. */
  id: string;
  /** The transcript entry it is, as JSON text. */
  line: string;
}

/** A reply the browser extension claimed, with the claude.ai session it is for. */
export interface BrowserCloudReply extends CloudChatReply {
  cloudSessionId: string;
}

/** A waiting reply's wake: the job that has a host send it once the Stop hook has had its time. */
export interface CloudReplyWake {
  sessionId: SessionId;
  replyId: string;
}

/**
 * A Claude Code cloud session's chat: its transcript lines and the replies
 * waiting for its Stop hook. It takes no access scope, as the terminal watches
 * do not: every caller loads the session first and passes its ids here, and a
 * read of the chat names the workspace as well as the session.
 */
export interface SessionCloudChatRepositoryPort {
  /**
   * Stores `lines` as numbers `from` on; a number already held keeps what it
   * had, and a session the extension has read takes none. How many were new.
   */
  appendLines(
    organizationId: OrganizationId,
    sessionId: SessionId,
    from: number,
    lines: readonly string[],
  ): Promise<number>;
  /**
   * Stores events the browser extension read, after the lines already held,
   * skipping any it holds already; the first batch for a session replaces the
   * lines its hook sent, which `appendLines` then leaves alone. How many were new.
   */
  appendEvents(
    organizationId: OrganizationId,
    sessionId: SessionId,
    events: readonly CloudChatEvent[],
    /** The log place of the first event; the others follow it. */
    from: number,
  ): Promise<number>;
  /**
   * How many lines the copy holds before `before`. A reader compares it with
   * how many it has read: lines that landed below what it read (a stretch of
   * the log sent after a newer one) make the two differ.
   */
  countLinesBefore(
    organizationId: OrganizationId,
    sessionId: SessionId,
    before: number,
  ): Promise<number>;
  /** Where the session's lines came from: the extension once it has sent any, else the hook. */
  findSource(organizationId: OrganizationId, sessionId: SessionId): Promise<CloudChatSource>;
  /** The last `limit` lines, in order. */
  findLastLines(
    organizationId: OrganizationId,
    sessionId: SessionId,
    limit: number,
  ): Promise<CloudChatLine[]>;
  /** The lines from `from` on, in order, at most `limit`; with no `from`, from the copy's first line. */
  findLines(
    organizationId: OrganizationId,
    sessionId: SessionId,
    from: number | undefined,
    limit: number,
  ): Promise<CloudChatLine[]>;
  /**
   * A reply for the agent, waiting until the Stop hook collects it, with its
   * wake staged in the same transaction for `wakeAt`: a reply is never kept
   * without the job that sends it if the hook does not come.
   */
  addReply(
    organizationId: OrganizationId,
    sessionId: SessionId,
    authorId: string,
    text: string,
    wakeAt: Date,
  ): Promise<CloudChatReply>;
  /** The session's replies, oldest first, at most `limit`. */
  findReplies(
    organizationId: OrganizationId,
    sessionId: SessionId,
    limit: number,
  ): Promise<CloudChatReply[]>;
  /**
   * The oldest reply still waiting, now collected at the database's time (the
   * clock its `createdAt` came from); none waiting is null. Two hooks never
   * take one.
   */
  collectReply(sessionId: SessionId): Promise<CloudChatReply | null>;
  /**
   * The reply `replyId` of `sessionId`, claimed for a host to send it, if it
   * still waits; null when the hook (or an earlier wake) took it. The same
   * claim as `collectReply`'s, so only one of them ever has it.
   */
  claimReplyForHost(sessionId: SessionId, replyId: string): Promise<CloudChatReply | null>;
  /**
   * Every reply `authorId` typed that still waits, in this workspace's Claude
   * Code cloud sessions that are still open, now claimed for the browser
   * extension to post on claude.ai as that person; oldest first. The same
   * claim as the hook's and the host's, so only one of them ever has a reply.
   * The claim holds `leaseSeconds`: unconfirmed past it, the reply waits again
   * for any of the three, so a claim whose post never happened is not lost.
   */
  claimRepliesForBrowser(
    organizationId: OrganizationId,
    authorId: string,
    leaseSeconds: number,
  ): Promise<BrowserCloudReply[]>;
  /**
   * When the browser extension holds a reply's claim, unconfirmed, the wake
   * that found it taken is staged again for just after the claim's lease ends,
   * so a reply the extension never posts still reaches a host. Answers when,
   * or null when nothing holds it that way (delivered, or another way's).
   */
  deferWakeWhileLeased(sessionId: SessionId, replyId: string): Promise<Date | null>;
  /**
   * The extension's word that claude.ai took a reply it claimed: the claim no
   * longer lapses. Whether it was the caller's claim, still held.
   */
  confirmBrowserDelivery(
    organizationId: OrganizationId,
    authorId: string,
    replyId: string,
  ): Promise<boolean>;
  /**
   * Hands a reply the extension claimed back, when claude.ai refused it, so
   * the Stop hook or a host can deliver it. Whether it was the extension's.
   */
  releaseBrowserClaim(
    organizationId: OrganizationId,
    authorId: string,
    replyId: string,
  ): Promise<boolean>;
  /**
   * Hands a host's claim back to the Stop hook: the host certainly did not
   * send it. A reply the hook holds is left as it is.
   */
  releaseHostClaim(sessionId: SessionId, replyId: string): Promise<void>;
}
