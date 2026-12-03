import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** A group chat deleted, with its lines and its members' turns in it. */
export class DeleteBotGroupChatCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly groupChatId: string;

  constructor(props: CommandProps<DeleteBotGroupChatCommand>) {
    super(props);
    this.scope = props.scope;
    this.groupChatId = props.groupChatId;
  }
}
