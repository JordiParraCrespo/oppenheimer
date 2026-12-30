import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';

/**
 * A person muted a session or unmuted it. Nothing about the session moved, but
 * what its reader is answered did (`muted`, `unattended`), so the workspace's
 * open clients read it again.
 */
export class SessionMuteChangedDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly userId: string;
  readonly muted: boolean;

  constructor(props: DomainEventProps<SessionMuteChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.muted = props.muted;
  }
}
