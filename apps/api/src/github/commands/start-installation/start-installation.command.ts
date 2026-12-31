import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

export class StartInstallationCommand extends CommandBase {
  /** From the resolved access scope, never from the body. */
  readonly organizationId: OrganizationId;
  /** The person the state is minted for; only they can redeem it. */
  readonly userId: UserId;

  constructor(props: CommandProps<StartInstallationCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.userId = props.userId;
  }
}
