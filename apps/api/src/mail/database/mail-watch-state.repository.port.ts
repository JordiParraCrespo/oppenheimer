import type { MailWatchState } from '../domain/mail-track.types';

/**
 * The tracked watches' ledgers, for the poll, which runs as nobody: a row is
 * found by its trigger, which the poll read from the live routines, and
 * written only at the version it was read at.
 */
export interface MailWatchStateRepositoryPort {
  /** The ledgers of these triggers that exist; a watch never stored has none. */
  findMany(triggerIds: readonly string[]): Promise<MailWatchState[]>;
  /**
   * Writes a ledger at the version it was read at (0 inserts it): a poll that
   * overlapped another and lost answers false and writes nothing, and the
   * next poll reads it afresh.
   */
  write(state: MailWatchState): Promise<boolean>;
}
