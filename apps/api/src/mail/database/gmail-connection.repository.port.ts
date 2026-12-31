import type { AccessScope } from '@oppenheimer/backend-authz';
import type { GmailWatchFailure } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { GmailConnectionEntity } from '../domain/gmail-connection.entity';

/**
 * A connection is a person's: every read is of the caller's own, in their
 * workspace. A person holds at most five, so a list of them is bounded.
 */
export interface GmailConnectionRepositoryPort {
  /** The caller's own accounts, oldest first. */
  findAllOwn(scope: AccessScope): Promise<GmailConnectionEntity[]>;
  /** One of the caller's own; someone else's is none. */
  findOwnById(scope: AccessScope, id: string): Promise<Option<GmailConnectionEntity>>;
  /**
   * Adds an account while the person holds fewer than `limit` in the workspace.
   * Their accounts are added one at a time, so two at once never both take the
   * last place. `taken` when they already hold this one.
   */
  insert(connection: GmailConnectionEntity, limit: number): Promise<CappedInsertOutcome>;
  /** Writes a reconnect: the new grant, its account and the status (with when it was lost), nothing else. */
  saveGrant(connection: GmailConnectionEntity): Promise<void>;
  /** Writes a rename: the label, nothing else. */
  saveLabel(connection: GmailConnectionEntity): Promise<void>;
  /**
   * Moves the poll's history mark, only from the mark the connection was read
   * with: a poll that overlapped another and lost answers false and moves
   * nothing. Nothing else on the row is written.
   */
  markHistory(connection: GmailConnectionEntity, historyId: string): Promise<boolean>;
  /**
   * Drops the history mark of every connection but these, the ones the poll
   * reads: an account nothing watches, or one that cannot be read, starts
   * again from now when it is next read, so mail from the gap never wakes
   * a routine. Answers how many marks it dropped.
   */
  forgetHistoryExcept(polledIds: readonly string[]): Promise<number>;
  /** The active connections with these ids, whoever's: for the poll, which runs as nobody. */
  findManyForSystem(ids: readonly string[]): Promise<GmailConnectionEntity[]>;
  /**
   * The poll read the account at `at`; `historyReset` when Gmail no longer kept
   * the history its mark pointed at. One row per account, never a row per
   * message; an older read never moves `checkedAt` or `historyResetAt` back.
   */
  recordWatchRead(connectionId: string, at: Date, historyReset: boolean): Promise<void>;
  /** The poll could not read the account at `at`; an older failure never replaces a newer one. */
  recordWatchFailure(connectionId: string, at: Date, failure: GmailWatchFailure): Promise<void>;
  /**
   * Writes a grant Google dropped (`revoke`), once: only while the row is
   * active and still holds the grant the call was made with. A second call
   * that failed the same way, or one that failed on the old grant after a
   * reconnect, changes and announces nothing.
   */
  markRevoked(connection: GmailConnectionEntity): Promise<void>;
  delete(connection: GmailConnectionEntity): Promise<void>;
}
