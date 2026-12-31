import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/** Dream a bot's memory; dispatched by the `bot-dreams` worker. `force`: its owner asked. */
export class DreamBotMemoryCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;
  readonly force: boolean;

  constructor(props: CommandProps<DreamBotMemoryCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.force = props.force;
  }
}
