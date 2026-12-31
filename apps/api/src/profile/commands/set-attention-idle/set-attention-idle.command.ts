import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/** Set how long the caller may sit still before their time on a session stops counting as attended. */
export class SetAttentionIdleCommand extends CommandBase {
  readonly userId: UserId;
  readonly seconds: number;

  constructor(props: CommandProps<SetAttentionIdleCommand>) {
    super(props);
    this.userId = props.userId;
    this.seconds = props.seconds;
  }
}
