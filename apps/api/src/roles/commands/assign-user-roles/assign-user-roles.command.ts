import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

export class AssignUserRolesCommand extends CommandBase {
  readonly userId: UserId;
  readonly roleIds: string[];
  readonly organizationId?: OrganizationId | null;

  readonly actorId?: UserId;
  readonly actorRole?: string;

  constructor(props: CommandProps<AssignUserRolesCommand>) {
    super(props);
    this.userId = props.userId;
    this.roleIds = props.roleIds;
    this.organizationId = props.organizationId;
    this.actorId = props.actorId;
    this.actorRole = props.actorRole;
  }
}
