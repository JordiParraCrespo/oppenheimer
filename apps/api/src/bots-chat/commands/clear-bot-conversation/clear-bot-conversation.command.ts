import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class ClearBotConversationCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: CommandProps<ClearBotConversationCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
