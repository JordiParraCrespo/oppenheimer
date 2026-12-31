import type { OrganizationId } from '@oppenheimer/shared';

/**
 * A tracked mail watch's state: what one trigger has told about the items it
 * follows. Its own, apart from the hub's dedupe of mail by account and
 * message, which says only that a mail was read, never what it said of an item.
 */

/** One item as last told: its id, its state, and the mail that said it. */
export interface TrackedItem {
  key: string;
  state: string;
  messageId: string;
  /** When Gmail received that mail: an older mail never overwrites what a newer one said. */
  at: Date;
}

/** One trigger's ledger; `version` 0 is a watch never stored. */
export interface MailWatchState {
  triggerId: string;
  organizationId: OrganizationId;
  /** The account's history mark this watch last read up to; null before its first read. */
  historyId: string | null;
  items: TrackedItem[];
  /**
   * The delivery this ledger's last change owes the hub, kept until it is
   * handed over: written with the change, so a poll that dies or fails
   * between the two leaves it for the next poll to hand over, never a change
   * told in the ledger and nowhere else.
   */
  pending: PendingDelivery | null;
  version: number;
}

/** A delivery owed to the hub: its id (the hub stores one id once) and its payload. */
export interface PendingDelivery {
  deliveryId: string;
  payload: Record<string, unknown>;
}

/** An item whose state changed, with what it was before (null for one never told). */
export interface TrackedChange extends TrackedItem {
  previous: string | null;
}
