import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ProjectId } from '@oppenheimer/shared';

/**
 * Whether this command restored the project or found it already active, which
 * no read can tell afterwards.
 */
export interface RestoreProjectResult {
  restored: boolean;
}

export class RestoreProjectCommand extends CommandBase {
  /** The write loads through the same scoped read the queries use. */
  readonly scope: AccessScope;
  readonly projectId: ProjectId;

  constructor(props: CommandProps<RestoreProjectCommand>) {
    super(props);
    this.scope = props.scope;
    this.projectId = props.projectId;
  }
}
