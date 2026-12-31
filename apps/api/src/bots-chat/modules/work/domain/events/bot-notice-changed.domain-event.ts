import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * Raised when a bot sends the person a notice (`notify`), in place of its last one. The
 * workspace stream announces it, so the Inbox shows it without a poll.
 */
export class BotNoticeChangedDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;

  constructor(props: DomainEventProps<BotNoticeChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
  }
}
