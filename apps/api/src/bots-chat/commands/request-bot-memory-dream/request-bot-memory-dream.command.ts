import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** The owner's "Tidy now", on the bot's Memory page or its MEMORY.md: the bot dreams its memory, whatever the trigger would say. */
export class RequestBotMemoryDreamCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: CommandProps<RequestBotMemoryDreamCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
