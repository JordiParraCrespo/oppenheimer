import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { UserId } from '@oppenheimer/shared';

/** Raised when a token is revoked, so the session cached for it can be dropped. */
export class ApiTokenRevokedDomainEvent extends DomainEvent {
  readonly userId: UserId;
  readonly tokenHash: string;

  constructor(props: DomainEventProps<ApiTokenRevokedDomainEvent>) {
    super(props);
    this.userId = props.userId;
    this.tokenHash = props.tokenHash;
  }
}
