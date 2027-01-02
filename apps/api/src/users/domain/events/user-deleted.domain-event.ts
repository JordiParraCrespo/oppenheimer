import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { UserId } from '@oppenheimer/shared';

export class UserDeletedDomainEvent extends DomainEvent<UserId> {
  readonly email: string;

  constructor(props: DomainEventProps<UserDeletedDomainEvent>) {
    super(props);
    this.email = props.email;
  }
}
