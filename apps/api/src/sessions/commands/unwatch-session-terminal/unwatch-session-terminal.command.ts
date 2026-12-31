import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';

/**
 * Stop a terminal watch. By the workspace rather than a caller's scope: the
 * module that asked for the watch ends it when its own reason ends, which
 * may be after its owner lost the session.
 */
export class UnwatchSessionTerminalCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly sessionId: SessionId;
  readonly watchId: string;

  constructor(props: CommandProps<UnwatchSessionTerminalCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.sessionId = props.sessionId;
    this.watchId = props.watchId;
  }
}
