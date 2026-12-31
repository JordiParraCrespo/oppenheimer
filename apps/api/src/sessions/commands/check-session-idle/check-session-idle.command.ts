import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';

export class CheckSessionIdleCommand extends CommandBase {
  readonly sessionId: SessionId;
  readonly organizationId: OrganizationId;
  readonly activitySeq: number;

  constructor(props: CommandProps<CheckSessionIdleCommand>) {
    super(props);
    this.sessionId = props.sessionId;
    this.organizationId = props.organizationId;
    this.activitySeq = props.activitySeq;
  }
}
