import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class DeleteUserCommand extends CommandBase {
  readonly userId: UserId;
  /** The administrator asking, held to `AccountChangePolicy`; absent when nobody else is. */
  readonly actorId?: UserId;
  /**
   * What the person typed to confirm deleting their own account, which must
   * be its email. Absent on the admin path, where the policy is the check.
   */
  readonly confirmation?: string;

  constructor(props: CommandProps<DeleteUserCommand>) {
    super(props);
    this.userId = props.userId;
    this.actorId = props.actorId;
    this.confirmation = props.confirmation;
  }
}
