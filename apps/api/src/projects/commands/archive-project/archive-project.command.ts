import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ProjectId } from '@oppenheimer/shared';

export class ArchiveProjectCommand extends CommandBase {
  /** The write loads through the same scoped read the queries use. */
  readonly scope: AccessScope;
  readonly projectId: ProjectId;

  constructor(props: CommandProps<ArchiveProjectCommand>) {
    super(props);
    this.scope = props.scope;
    this.projectId = props.projectId;
  }
}
