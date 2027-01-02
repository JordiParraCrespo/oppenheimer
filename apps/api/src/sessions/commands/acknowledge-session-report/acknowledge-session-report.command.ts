import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { SessionId } from '@oppenheimer/shared';

export class AcknowledgeSessionReportCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;

  constructor(props: CommandProps<AcknowledgeSessionReportCommand>) {
    super(props);
    this.scope = props.scope;
    this.sessionId = props.sessionId;
  }
}
