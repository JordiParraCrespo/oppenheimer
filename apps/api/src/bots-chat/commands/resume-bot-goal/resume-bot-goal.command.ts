import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** The owner resumes a bot's paused goal. */
export class ResumeBotGoalCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: CommandProps<ResumeBotGoalCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
