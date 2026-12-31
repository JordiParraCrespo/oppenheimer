import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { SessionId } from '@oppenheimer/shared';

export class SetSessionVisibilityCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;
  readonly hidden: boolean;

  constructor(props: CommandProps<SetSessionVisibilityCommand>) {
    super(props);
    this.scope = props.scope;
    this.sessionId = props.sessionId;
    this.hidden = props.hidden;
  }
}
