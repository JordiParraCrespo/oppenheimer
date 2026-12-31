import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { UserId } from '@oppenheimer/shared';

/**
 * Raised when the account turns "Show sessions in the Claude app" on or off.
 * The hosts module sends it to every host of the account that is online; one
 * that is not takes it at its next hello.
 */
export class ClaudeRemoteControlChangedDomainEvent extends DomainEvent<UserId> {
  readonly enabled: boolean;

  constructor(props: DomainEventProps<ClaudeRemoteControlChangedDomainEvent>) {
    super(props);
    this.enabled = props.enabled;
  }
}
