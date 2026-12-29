import type { AttachTicket } from '../session-lookup.port';

export interface IssuedAttachTicket {
  ticket: string;
  url: string;
  expiresAt: Date;
  window: number;
}

/**
 * Mints a single-use attach ticket for a claim its caller has already judged,
 * or refuses with `SESSIONS_008` when the cache takes none.
 */
export interface AttachTicketIssuerPort {
  issue(claim: AttachTicket): Promise<IssuedAttachTicket>;
}
