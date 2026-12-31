import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class DeleteAvatarCommand extends CommandBase {
  readonly userId: UserId;

  constructor(props: CommandProps<DeleteAvatarCommand>) {
    super(props);
    this.userId = props.userId;
  }
}
