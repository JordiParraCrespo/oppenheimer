import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

export class DeleteRoleCommand extends CommandBase {
  readonly roleId: string;
  readonly organizationId?: OrganizationId | null;

  readonly actorId?: UserId;
  readonly actorRole?: string;

  constructor(props: CommandProps<DeleteRoleCommand>) {
    super(props);
    this.roleId = props.roleId;
    this.organizationId = props.organizationId;
    this.actorId = props.actorId;
    this.actorRole = props.actorRole;
  }
}
