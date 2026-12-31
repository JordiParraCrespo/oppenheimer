import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/**
 * Send a bot's urgent notice to its owner in a direct message from the bot's
 * Slack app: one line, on its own, outside any thread.
 */
export class NotifySlackOwnerCommand extends CommandBase {
  /** The bot's owner, whose own accounts are looked in. */
  readonly scope: AccessScope;
  /** The bot the notice is from: it must answer the owner there. */
  readonly botId: BotId;
  readonly text: string;

  constructor(props: CommandProps<NotifySlackOwnerCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.text = props.text;
  }
}
