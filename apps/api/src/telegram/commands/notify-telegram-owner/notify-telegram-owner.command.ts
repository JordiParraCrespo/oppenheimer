import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/**
 * Send a bot's urgent notice to its owner's own chat on the Telegram bot it
 * answers on: one line, as a message of its own, never a
 * tool's send, so it counts against no daily limit.
 */
export class NotifyTelegramOwnerCommand extends CommandBase {
  /** The bot's owner, whose own accounts are looked in. */
  readonly scope: AccessScope;
  /** The bot the notice is from: it must answer the owner there. */
  readonly botId: BotId;
  readonly text: string;

  constructor(props: CommandProps<NotifyTelegramOwnerCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.text = props.text;
  }
}
