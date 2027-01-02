import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ProjectId, SessionId } from '@oppenheimer/shared';

export class MoveSessionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;
  readonly projectId: ProjectId;

  constructor(props: CommandProps<MoveSessionCommand>) {
    super(props);
    this.scope = props.scope;
    this.sessionId = props.sessionId;
    this.projectId = props.projectId;
  }
}
