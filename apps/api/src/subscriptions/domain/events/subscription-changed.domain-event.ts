import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd';

/**
 * Raised when a plan is added, changed or removed. The workspace's consoles
 * re-read their subscriptions (`subscription.changed`).
 */
export class SubscriptionChangedDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly subscriptionId: string;

  constructor(props: DomainEventProps<SubscriptionChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.subscriptionId = props.subscriptionId;
  }
}
