import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, PermissionDefinition, UserId } from '@oppenheimer/shared';

export class UpdateRolePermissionsCommand extends CommandBase {
  readonly roleId: string;
  readonly permissions: PermissionDefinition[];

  readonly actorId?: UserId;
  readonly actorRole?: string;
  readonly organizationId?: OrganizationId | null;

  constructor(props: CommandProps<UpdateRolePermissionsCommand>) {
    super(props);
    this.roleId = props.roleId;
    this.permissions = props.permissions;
    this.actorId = props.actorId;
    this.actorRole = props.actorRole;
    this.organizationId = props.organizationId;
  }
}
