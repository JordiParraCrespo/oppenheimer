import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';

/**
 * A person muted a session or unmuted it. Nothing about the session moved, but
 * what its reader is answered did (`muted`, `unattended`), so the workspace's
 * open clients read it again.
 */
export class SessionMuteChangedDomainEvent extends DomainEvent<SessionId> {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly muted: boolean;

  constructor(props: DomainEventProps<SessionMuteChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.muted = props.muted;
  }
}
