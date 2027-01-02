import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/** Turn "Show sessions in the Claude app" on or off for the caller's account. */
export class SetClaudeRemoteControlCommand extends CommandBase {
  readonly userId: UserId;
  readonly enabled: boolean;

  constructor(props: CommandProps<SetClaudeRemoteControlCommand>) {
    super(props);
    this.userId = props.userId;
    this.enabled = props.enabled;
  }
}
