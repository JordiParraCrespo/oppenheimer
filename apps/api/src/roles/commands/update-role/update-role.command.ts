import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, PermissionDefinition, UserId } from '@oppenheimer/shared';

export class UpdateRoleCommand extends CommandBase {
  readonly roleId: string;
  readonly description?: string;
  readonly permissions?: PermissionDefinition[];

  readonly actorId?: UserId;
  readonly actorRole?: string;
  readonly organizationId?: OrganizationId | null;

  constructor(props: CommandProps<UpdateRoleCommand>) {
    super(props);
    this.roleId = props.roleId;
    this.description = props.description;
    this.permissions = props.permissions;
    this.actorId = props.actorId;
    this.actorRole = props.actorRole;
    this.organizationId = props.organizationId;
  }
}
