import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { PostBotGroupChatLineDto } from '@oppenheimer/shared';

/** A line of the person's in a group chat; the room's members answer it in turn. */
export class PostBotGroupChatLineCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly groupChatId: string;
  readonly input: PostBotGroupChatLineDto;

  constructor(props: CommandProps<PostBotGroupChatLineCommand>) {
    super(props);
    this.scope = props.scope;
    this.groupChatId = props.groupChatId;
    this.input = props.input;
  }
}
