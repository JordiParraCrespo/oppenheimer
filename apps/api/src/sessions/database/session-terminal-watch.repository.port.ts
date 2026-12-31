import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { SessionTerminalWatchEntity } from '../domain/terminal/session-terminal-watch.entity';

/** What an insert came to: stored, the session's places taken, or no such session. */
// allow(repeated-set): a bot's permission rule is capped the same way, by its own port; each may answer something more alone
export type TerminalWatchInsert = 'inserted' | 'full' | 'missing';

/**
 * A session's terminal watches. Unscoped by design, as the share's is: the
 * command loads the session through the scoped loader first and passes its
 * ids here, and a hello's reconciliation reads them for a host it already
 * matched to its rows.
 */
export interface SessionTerminalWatchRepositoryPort {
  /** The watch, unless the session already holds `max`: counted under a lock on the session row. */
  insert(watch: SessionTerminalWatchEntity, max: number): Promise<TerminalWatchInsert>;
  /** The watches of these sessions, oldest first. */
  findForSessions(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<SessionTerminalWatchEntity[]>;
  findOne(
    organizationId: OrganizationId,
    sessionId: SessionId,
    watchId: string,
  ): Promise<Option<SessionTerminalWatchEntity>>;
  /**
   * Records the runner's newest count for a watch, never lowering it: reports
   * may arrive out of order. A watch already removed is nothing to record.
   */
  recordMatches(organizationId: OrganizationId, watchId: string, count: number): Promise<void>;
  /** Removes one; whether there was one to remove. */
  delete(organizationId: OrganizationId, sessionId: SessionId, watchId: string): Promise<boolean>;
}
