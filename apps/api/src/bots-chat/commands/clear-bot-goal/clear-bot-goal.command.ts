import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** The owner stops a bot's goal. */
export class ClearBotGoalCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: CommandProps<ClearBotGoalCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
