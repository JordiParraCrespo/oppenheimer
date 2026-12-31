import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { HostId, OrganizationId, ProjectId, SessionId } from '@oppenheimer/shared';

/**
 * Raised when a session row exists and its first log entry is written.
 *
 * Carries the host and the project so a consumer need not re-read the aggregate
 * for them. Nothing subscribes yet: the create handler dispatches the job itself.
 */
export class SessionCreatedDomainEvent extends DomainEvent<SessionId> {
  readonly organizationId: OrganizationId;
  readonly projectId: ProjectId;
  readonly hostId: HostId;
  readonly slug: string;
  readonly agent: string;

  constructor(props: DomainEventProps<SessionCreatedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.projectId = props.projectId;
    this.hostId = props.hostId;
    this.slug = props.slug;
    this.agent = props.agent;
  }
}
