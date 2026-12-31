import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, ProjectId } from '@oppenheimer/shared';

/**
 * Raised when a project is retired. Nothing new is listed under it, so what
 * would start work in it — an automation — stops now rather than failing at
 * its next firing.
 */
export class ProjectArchivedDomainEvent extends DomainEvent<ProjectId> {
  readonly organizationId: OrganizationId;

  constructor(props: DomainEventProps<ProjectArchivedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
  }
}
