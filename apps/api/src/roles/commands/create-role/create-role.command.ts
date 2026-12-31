import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, PermissionDefinition, UserId } from '@oppenheimer/shared';

export class CreateRoleCommand extends CommandBase {
  readonly name: string;
  readonly description?: string;
  readonly permissions: PermissionDefinition[];

  readonly actorId?: UserId;
  readonly actorRole?: string;
  readonly organizationId?: OrganizationId | null;
  /**
   * Create a global role (no organization) on purpose. Without it, a missing
   * `organizationId` is refused rather than read as "global"; with it, the
   * actor must hold `manage all`. `POST /v1/roles` sets it only for a caller
   * with no active organization whose ability holds `manage all`.
   */
  readonly global?: boolean;

  constructor(props: CommandProps<CreateRoleCommand>) {
    super(props);
    this.name = props.name;
    this.description = props.description;
    this.permissions = props.permissions;
    this.actorId = props.actorId;
    this.actorRole = props.actorRole;
    this.organizationId = props.organizationId;
    this.global = props.global;
  }
}
