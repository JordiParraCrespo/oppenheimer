import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import type { TurnOrigin, TurnState } from '../transcript/session-turn.policy';

/**
 * Raised when a session's turn moved state — opened, started, waiting, or
 * ended. It is how a consumer that owns a turn's *reason* (an automation's run,
 * a Slack thread) is to hear that the work finished, without reading this
 * module's tables; nothing subscribes yet.
 */
export class SessionTurnChangedDomainEvent extends DomainEvent<SessionId> {
  readonly organizationId: OrganizationId;
  readonly turn: number;
  readonly origin: TurnOrigin;
  readonly from: TurnState | null;
  readonly to: TurnState;

  constructor(props: DomainEventProps<SessionTurnChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.turn = props.turn;
    this.origin = props.origin;
    this.from = props.from;
    this.to = props.to;
  }
}
