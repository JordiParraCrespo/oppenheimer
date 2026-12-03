import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd';

/**
 * Raised when a committed write puts a live session into a quiet period whose
 * 30-minute unattended check has not been scheduled yet (or resets an existing
 * quiet period to a newer activity epoch). The handler stages a delayed job on
 * `session-idle-checks` for `dueAt`.
 */
export class SessionIdleCheckScheduledDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly activitySeq: number;
  readonly dueAt: string;

  constructor(props: DomainEventProps<SessionIdleCheckScheduledDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.activitySeq = props.activitySeq;
    this.dueAt = props.dueAt;
  }
}
