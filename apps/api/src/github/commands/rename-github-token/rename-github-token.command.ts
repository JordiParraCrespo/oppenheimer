import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/** Gives one of the caller's tokens another label. */
export class RenameGithubTokenCommand extends CommandBase {
  readonly userId: UserId;
  readonly tokenId: string;
  readonly label: string;

  constructor(props: CommandProps<RenameGithubTokenCommand>) {
    super(props);
    this.userId = props.userId;
    this.tokenId = props.tokenId;
    this.label = props.label;
  }
}
