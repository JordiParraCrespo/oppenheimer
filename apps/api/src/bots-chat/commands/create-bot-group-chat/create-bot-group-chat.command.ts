import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { CreateBotGroupChatDto } from '@oppenheimer/shared';

/** A new group chat of the caller's bots. */
export class CreateBotGroupChatCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly input: CreateBotGroupChatDto;

  constructor(props: CommandProps<CreateBotGroupChatCommand>) {
    super(props);
    this.scope = props.scope;
    this.input = props.input;
  }
}
