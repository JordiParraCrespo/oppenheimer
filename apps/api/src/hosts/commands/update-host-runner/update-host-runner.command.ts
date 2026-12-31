import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';

export class UpdateHostRunnerCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly hostId: HostId;

  constructor(props: CommandProps<UpdateHostRunnerCommand>) {
    super(props);
    this.scope = props.scope;
    this.hostId = props.hostId;
  }
}
