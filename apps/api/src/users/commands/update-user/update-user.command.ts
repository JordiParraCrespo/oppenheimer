import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class UpdateUserCommand extends CommandBase {
  readonly userId: UserId;
  /** The administrator asking, held to `AccountChangePolicy`; absent when nobody else is. */
  readonly actorId?: UserId;
  readonly firstName?: string;
  readonly lastName?: string;
  readonly isActive?: boolean;

  constructor(props: CommandProps<UpdateUserCommand>) {
    super(props);
    this.userId = props.userId;
    this.actorId = props.actorId;
    this.firstName = props.firstName;
    this.lastName = props.lastName;
    this.isActive = props.isActive;
  }
}
