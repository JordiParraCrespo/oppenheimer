import type { DomainEvent } from '@oppenheimer/backend-ddd';

/** Which session a person mutes, in which workspace. */
export interface SessionMuteKey {
  userId: string;
  organizationId: string;
  sessionId: string;
}

/**
 * People's mutes on sessions (`session_mute`). Unscoped by design, as the
 * share's is: the command loads the session through the scoped loader first,
 * and a read passes the ids of sessions it already returned.
 */
export interface SessionMuteRepositoryPort {
  /**
   * Mutes or unmutes; whether that changed anything. `changed` is staged on the
   * outbox in the same transaction, only when it did.
   */
  set(key: SessionMuteKey, muted: boolean, changed: DomainEvent): Promise<boolean>;
  /** The ids among `sessionIds` this person muted. */
  mutedAmong(userId: string, sessionIds: readonly string[]): Promise<ReadonlySet<string>>;
}
