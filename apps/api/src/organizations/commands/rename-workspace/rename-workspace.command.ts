import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';

export class RenameWorkspaceCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly workspaceId: string;
  readonly resourceScope: ResourceScope | undefined;
  readonly name: string;

  constructor(props: CommandProps<RenameWorkspaceCommand>) {
    super(props);
    this.headers = props.headers;
    this.workspaceId = props.workspaceId;
    this.resourceScope = props.resourceScope;
    this.name = props.name;
  }
}
