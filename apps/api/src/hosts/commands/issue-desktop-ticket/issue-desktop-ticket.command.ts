import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';

export class IssueDesktopTicketCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly hostId: HostId;

  constructor(props: CommandProps<IssueDesktopTicketCommand>) {
    super(props);
    this.scope = props.scope;
    this.hostId = props.hostId;
  }
}
