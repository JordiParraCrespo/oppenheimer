import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class UpdateWhatsappAccountCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly accountId: string;
  /** The caller's Oppenheimer bot that answers them here by default; null for none. */
  readonly answeringBotId: BotId | null;

  constructor(props: CommandProps<UpdateWhatsappAccountCommand>) {
    super(props);
    this.scope = props.scope;
    this.accountId = props.accountId;
    this.answeringBotId = props.answeringBotId;
  }
}
