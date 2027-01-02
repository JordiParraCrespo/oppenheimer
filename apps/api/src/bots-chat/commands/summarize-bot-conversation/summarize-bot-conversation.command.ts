import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/** Fold a bot's oldest uncovered messages into its summary; dispatched by the `bot-summaries` worker. */
export class SummarizeBotConversationCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;

  constructor(props: CommandProps<SummarizeBotConversationCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
  }
}
