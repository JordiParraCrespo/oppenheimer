import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Option } from 'oxide.ts';
import type { CappedInsertOutcome } from '../../config/capped-insert';
import type { CalendarConnectionEntity } from '../domain/calendar-connection.entity';

/**
 * A connection is a person's: every read is of the caller's own, in their
 * workspace. A person holds at most five, so a list of them is bounded.
 */
export interface CalendarConnectionRepositoryPort {
  /** The caller's own accounts, oldest first: the order their events are read and deduplicated in. */
  findAllOwn(scope: AccessScope): Promise<CalendarConnectionEntity[]>;
  /** One of the caller's own; someone else's is none. */
  findOwnById(scope: AccessScope, id: string): Promise<Option<CalendarConnectionEntity>>;
  /**
   * Adds an account while the person holds fewer than `limit` in the workspace.
   * Their accounts are added one at a time, so two at once never both take the
   * last place, nor one colour. `taken` when one they hold by then is this
   * account, or has its colour.
   */
  insert(connection: CalendarConnectionEntity, limit: number): Promise<CappedInsertOutcome>;
  /** Writes a reconnect: the new grant, its account and the status, nothing else. */
  saveGrant(connection: CalendarConnectionEntity): Promise<void>;
  /**
   * Marks the grant that was read revoked, only while the row still holds it: a
   * reconnect that landed meanwhile stays active.
   */
  markRevoked(connection: CalendarConnectionEntity): Promise<void>;
  /**
   * Keys a row written before accounts were keyed by Google's `sub`, once a
   * token refresh says which account it is. Leaves it unkeyed when another of
   * the person's rows already holds that subject.
   */
  fillSubject(connection: CalendarConnectionEntity, subject: string): Promise<void>;
  delete(connection: CalendarConnectionEntity): Promise<void>;
}
