import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** The bundle of a bot's home its home host sent after a commit. */
export class KeepBotHomeCommand extends CommandBase {
  readonly hostId: string;
  readonly botId: string;
  readonly bundle: Buffer;

  constructor(props: CommandProps<KeepBotHomeCommand>) {
    super(props);
    this.hostId = props.hostId;
    this.botId = props.botId;
    this.bundle = props.bundle;
  }
}
