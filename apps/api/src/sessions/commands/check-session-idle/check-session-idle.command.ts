import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

export class CheckSessionIdleCommand extends CommandBase {
  readonly sessionId: string;
  readonly organizationId: string;
  readonly activitySeq: number;

  constructor(props: CommandProps<CheckSessionIdleCommand>) {
    super(props);
    this.sessionId = props.sessionId;
    this.organizationId = props.organizationId;
    this.activitySeq = props.activitySeq;
  }
}
