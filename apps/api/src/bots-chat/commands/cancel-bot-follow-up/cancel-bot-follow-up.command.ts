import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** The owner stops a follow-up a bot promised. */
export class CancelBotFollowUpCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly followUpId: string;

  constructor(props: CommandProps<CancelBotFollowUpCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.followUpId = props.followUpId;
  }
}
