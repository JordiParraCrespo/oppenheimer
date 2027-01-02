import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class CancelBotTurnCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly turnId: string;

  constructor(props: CommandProps<CancelBotTurnCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.turnId = props.turnId;
  }
}
