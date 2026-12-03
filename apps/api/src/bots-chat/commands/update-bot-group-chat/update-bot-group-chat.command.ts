import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UpdateBotGroupChatDto } from '@oppenheimer/shared';

/** A group chat renamed, or its members replaced. */
export class UpdateBotGroupChatCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly groupChatId: string;
  readonly input: UpdateBotGroupChatDto;

  constructor(props: CommandProps<UpdateBotGroupChatCommand>) {
    super(props);
    this.scope = props.scope;
    this.groupChatId = props.groupChatId;
    this.input = props.input;
  }
}
