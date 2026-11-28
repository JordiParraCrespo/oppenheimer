import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/**
 * Send a bot's urgent notice to its owner's own chat on a number where it
 * answers them (bots.md, `notify`): one line, as a message of its own, never
 * a tool's send, so it counts against no daily limit.
 */
export class NotifyWhatsappOwnerCommand extends CommandBase {
  /** The bot's owner, whose own accounts are looked in. */
  readonly scope: AccessScope;
  /** The bot the notice is from: it must answer the owner there. */
  readonly botId: string;
  readonly text: string;

  constructor(props: CommandProps<NotifyWhatsappOwnerCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.text = props.text;
  }
}
