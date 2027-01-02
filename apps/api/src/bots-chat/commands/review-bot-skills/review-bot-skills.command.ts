import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/** Review a turn's skills; dispatched by the `bot-dreams` worker after the turn ended. */
export class ReviewBotSkillsCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;
  readonly turnId: string;

  constructor(props: CommandProps<ReviewBotSkillsCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.turnId = props.turnId;
  }
}
