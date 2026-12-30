import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';

/**
 * Raised when Google drops an account's grant and when the account is
 * reconnected. Its owner's consoles re-read their accounts
 * (`gmailConnection.changed`), whose Inbox lists the dropped ones.
 */
export class GmailConnectionChangedDomainEvent extends DomainEvent {
  readonly userId: string;

  constructor(props: DomainEventProps<GmailConnectionChangedDomainEvent>) {
    super(props);
    this.userId = props.userId;
  }
}
