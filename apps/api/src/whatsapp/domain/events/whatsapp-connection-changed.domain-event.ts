import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { UserId } from '@oppenheimer/shared';

/**
 * Raised when a paired number is lost (logged out, its keys gone) and when it
 * is linked again. Its owner's consoles re-read their numbers
 * (`whatsappAccount.changed`), whose Inbox lists the lost ones.
 */
export class WhatsappConnectionChangedDomainEvent extends DomainEvent {
  readonly userId: UserId;

  constructor(props: DomainEventProps<WhatsappConnectionChangedDomainEvent>) {
    super(props);
    this.userId = props.userId;
  }
}
