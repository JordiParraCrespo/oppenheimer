import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd';
import type { SessionInteractionSource } from '../session-log-entry.factory';

/**
 * Staged atomically with a cloud chat write (`session_cloud_reply` or
 * `session_cloud_line`) so the session's 30-minute idle clock resets through
 * the outbox without a second transaction in the HTTP command handler.
 */
export class SessionCloudActivityDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly source: Exclude<SessionInteractionSource, 'terminal'>;
  /** Present for a cloud reply, so the interaction event is keyed by that reply and never throttled away. */
  readonly activityId: string | null;

  constructor(props: DomainEventProps<SessionCloudActivityDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.source = props.source;
    this.activityId = props.activityId;
  }
}
