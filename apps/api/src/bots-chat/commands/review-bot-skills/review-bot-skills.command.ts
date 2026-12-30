import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Review a turn's skills; dispatched by the `bot-dreams` worker after the turn ended. */
export class ReviewBotSkillsCommand extends CommandBase {
  readonly organizationId: string;
  readonly botId: string;
  readonly turnId: string;

  constructor(props: CommandProps<ReviewBotSkillsCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.turnId = props.turnId;
  }
}
