import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { BotApprovalStatus, BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * Raised when an approval is written in a new state: raised (`pending`),
 * decided, expired, or its call's result recorded. The workspace stream
 * announces it, so the Inbox's pending approvals move without a poll.
 */
export class BotApprovalChangedDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;
  readonly status: BotApprovalStatus;

  constructor(props: DomainEventProps<BotApprovalChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.status = props.status;
  }
}
