import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ResourceScope, UserId } from '@oppenheimer/shared';

export class RemoveWorkspaceMemberCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly workspaceId: string;
  readonly resourceScope: ResourceScope | undefined;
  readonly userId: UserId;

  constructor(props: CommandProps<RemoveWorkspaceMemberCommand>) {
    super(props);
    this.headers = props.headers;
    this.workspaceId = props.workspaceId;
    this.resourceScope = props.resourceScope;
    this.userId = props.userId;
  }
}
