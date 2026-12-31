import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { UserId } from '@oppenheimer/shared';

/**
 * Raised when Google drops an account's grant and when the account is
 * reconnected. Its owner's consoles re-read their accounts
 * (`gmailConnection.changed`), whose Inbox lists the dropped ones.
 */
export class GmailConnectionChangedDomainEvent extends DomainEvent {
  readonly userId: UserId;

  constructor(props: DomainEventProps<GmailConnectionChangedDomainEvent>) {
    super(props);
    this.userId = props.userId;
  }
}
