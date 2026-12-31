import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/** Curate a bot's skills; dispatched by the `bot-dreams` worker, the dream's second half. */
export class CurateBotSkillsCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;

  constructor(props: CommandProps<CurateBotSkillsCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
  }
}
