import { type CacheKey, cacheKey } from '@oppenheimer/backend-cache';
import type { HostId, OrganizationId, SessionId, UserId } from '@oppenheimer/shared';

/** Where an attach ticket is kept in the cache, until it is redeemed. */
export function attachTicketKey(ticket: string): CacheKey<AttachTicket> {
  return cacheKey('attach', ticket);
}

/**
 * What an attach ticket authorises, as the issuing handler stores it and the
 * relay reads it back on redemption. Published here, beside the lookup that
 * re-checks it, because the two are one contract: the ticket names a session
 * and a person, the lookup says whether that session can still be attached to.
 */
export interface AttachTicket {
  sessionId: SessionId;
  organizationId: OrganizationId;
  window: number;
  /**
   * The person the attach is judged as. Through a share, whoever shared the
   * session: a share opens what they could open, and no more.
   */
  userId: UserId;
  /** Present when the attach came through a share. */
  share?: AttachTicketShare;
  /**
   * `device`: the session's device screen, not a window's terminal.
   * `preview`: one of the session's ports, redeemed by its preview origin
   * rather than the attach socket.
   */
  target?: 'device' | 'preview';
  /** The port a `preview` ticket opens. */
  port?: number;
}

export interface AttachTicketShare {
  shareId: string;
  /** `read` access: the relay drops the attachment's input, the host attaches read-only. */
  readOnly: boolean;
  /** The signed-in guest, judged again on each re-check. */
  viewerUserId: UserId;
}

export interface SessionAttachTarget {
  id: string;
  organizationId: OrganizationId;
  hostId: HostId;
  /**
   * Three answers, because they end differently on the socket: `live` attaches;
   * `stopped` is tmux gone with the checkouts kept, so the console offers
   * Restart; `resolved` is the end. A boolean would give the last two one close
   * code and the person who pressed Stop a reconnect ladder instead of a button.
   */
  state: 'live' | 'stopped' | 'resolved';
}

/** What a `credentials.token` ask resolves to, before anything is minted. */
export interface SessionCredentialTarget {
  hostId: HostId;
  installationId: string;
  githubRepoId: number;
  /** `false` once the checkout was retired or the session resolved. */
  live: boolean;
  /** Who started the session: the person a token minted for it acts for. */
  createdByUserId: UserId;
}

/**
 * What the relay may know about a session when a browser redeems an attach
 * ticket, and nothing more: enough to decide whether the socket opens and
 * which link it opens on.
 *
 * It is a port rather than the repository because the repository can append,
 * and the door that appends is `RECORD_SESSION_EVENTS`, which checks the host.
 */
export interface SessionLookupPort {
  /** Unscoped: the ticket already proved who asked, and the caller re-checks membership. */
  findAttachTarget(sessionId: SessionId): Promise<SessionAttachTarget | null>;
  /** Unscoped: the runner proved which host it is, and the caller checks it matches. */
  findCredentialTarget(
    sessionId: SessionId,
    checkoutId: string,
  ): Promise<SessionCredentialTarget | null>;
}
