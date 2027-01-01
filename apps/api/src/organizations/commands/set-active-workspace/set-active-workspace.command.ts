import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';

export class SetActiveWorkspaceCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly workspaceId: string;
  readonly resourceScope: ResourceScope | undefined;

  constructor(props: CommandProps<SetActiveWorkspaceCommand>) {
    super(props);
    this.headers = props.headers;
    this.workspaceId = props.workspaceId;
    this.resourceScope = props.resourceScope;
  }
}
