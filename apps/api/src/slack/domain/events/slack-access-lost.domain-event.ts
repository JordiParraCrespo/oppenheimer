import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * A bot's Slack app can no longer read some channels: Slack refused its token
 * (`revoked`), the person disconnected it (`removed`), or the app was taken out
 * of one channel (`left_channel`, with that `channel`). Raised in the write
 * that records it, so the routines watching what it can no longer read are
 * paused, and say why, rather than wait for messages that never come. The
 * aggregate is the Slack app.
 */
export class SlackAccessLostDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;
  readonly cause: 'revoked' | 'removed' | 'left_channel';
  /** The one channel it left; null when it lost every channel. */
  readonly channel: string | null;

  constructor(props: DomainEventProps<SlackAccessLostDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.cause = props.cause;
    this.channel = props.channel;
  }
}
