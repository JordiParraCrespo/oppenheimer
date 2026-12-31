import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, UpdateBotDto } from '@oppenheimer/shared';

export class UpdateBotCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly input: UpdateBotDto;

  constructor(props: CommandProps<UpdateBotCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.input = props.input;
  }
}
