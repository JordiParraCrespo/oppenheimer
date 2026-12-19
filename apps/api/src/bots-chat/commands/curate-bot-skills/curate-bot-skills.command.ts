import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Curate a bot's skills; dispatched by the `bot-dreams` worker, the dream's second half. */
export class CurateBotSkillsCommand extends CommandBase {
  readonly organizationId: string;
  readonly botId: string;

  constructor(props: CommandProps<CurateBotSkillsCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
  }
}
