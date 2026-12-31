import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, SaveBotMemoryDto } from '@oppenheimer/shared';

export class SaveBotMemoryCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  /** The lines of the document the person touched. */
  readonly save: SaveBotMemoryDto;

  constructor(props: CommandProps<SaveBotMemoryCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.save = props.save;
  }
}
