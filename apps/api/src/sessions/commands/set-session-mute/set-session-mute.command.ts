import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { SessionId } from '@oppenheimer/shared';

export class SetSessionMuteCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;
  readonly muted: boolean;

  constructor(props: CommandProps<SetSessionMuteCommand>) {
    super(props);
    this.scope = props.scope;
    this.sessionId = props.sessionId;
    this.muted = props.muted;
  }
}
