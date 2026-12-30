import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';

/**
 * Raised when a live session's unattended check confirms it is still quiet
 * at the scheduled activity epoch. `workspace-events` turns it into
 * `session.changed` so connected consoles refresh right on time, and future
 * push/channel consumers can subscribe to the same event.
 */
export class SessionUnattendedDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly key: string;
  readonly since: string;

  constructor(props: DomainEventProps<SessionUnattendedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.key = props.key;
    this.since = props.since;
  }
}
