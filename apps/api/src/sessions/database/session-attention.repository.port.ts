import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import type { AttentionBucket } from '../domain/activity/session-attention.policy';

/** Whose time it is: the person, in the session's workspace. */
export interface AttentionOwner {
  organizationId: OrganizationId;
  userId: UserId;
  sessionId: SessionId;
}

export interface SessionAttentionRepositoryPort {
  /**
   * Keeps the greater of each stored total and the one sent, per hour of the
   * span. Answers false, writing nothing, when the span was written for
   * another person or another session.
   */
  record(owner: AttentionOwner, spanId: string, buckets: AttentionBucket[]): Promise<boolean>;
}
