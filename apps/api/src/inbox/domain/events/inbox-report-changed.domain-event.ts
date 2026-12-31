import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId } from '@oppenheimer/shared';

/**
 * Raised when a report is sent to a workspace's Inbox and when it is answered
 * there. The workspace's consoles re-read their reports (`inboxReport.changed`).
 */
export class InboxReportChangedDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  readonly reportId: string;

  constructor(props: DomainEventProps<InboxReportChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.reportId = props.reportId;
  }
}
