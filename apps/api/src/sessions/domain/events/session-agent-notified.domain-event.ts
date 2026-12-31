import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';

/**
 * Raised when a session's agent sent a line (`runner sessions notify`,
 * `agent.notified` in the log). It carries the notice's id, never its words:
 * whoever hears it (a bot
 * following the session) reads the session again and takes the notice it
 * holds, so a stale or redelivered event never speaks for a newer one.
 */
export class SessionAgentNotifiedDomainEvent extends DomainEvent<SessionId> {
  readonly organizationId: OrganizationId;
  /** The runner's id for the notice. */
  readonly noticeId: string;

  constructor(props: DomainEventProps<SessionAgentNotifiedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.noticeId = props.noticeId;
  }
}
