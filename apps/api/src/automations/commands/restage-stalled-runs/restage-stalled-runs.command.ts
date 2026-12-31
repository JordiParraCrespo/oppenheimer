import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** The minute's sweep: put back on the outbox the runs still pending well past their time. */
export class RestageStalledRunsCommand extends CommandBase {
  readonly now: Date;

  constructor(props: CommandProps<RestageStalledRunsCommand>) {
    super(props);
    this.now = props.now;
  }
}
