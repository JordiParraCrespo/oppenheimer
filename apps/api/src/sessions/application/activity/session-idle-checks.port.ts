import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import type { SessionUnattendedDomainEvent } from '../../domain/events/session-unattended.domain-event';

/** One scheduled unattended check, pinned to the activity epoch that started the quiet period. */
export interface SessionIdleCheck {
  sessionId: SessionId;
  organizationId: OrganizationId;
  activitySeq: number;
}

/** The unattended check of a quiet live session: scheduled, and announced when it finds one. Both survive a restart. */
export interface SessionIdleChecksPort {
  schedule(check: SessionIdleCheck, at: Date, correlationId: string | null): Promise<void>;
  announce(event: SessionUnattendedDomainEvent): Promise<void>;
}
