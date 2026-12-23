import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** When to run the job again, while another worker may still be making the call; null when it is over. */
export interface RunApprovedCallOutcome {
  comeBackAt: Date | null;
}

/** Carry out one approved call; dispatched by the `bot-approvals` worker. */
export class RunApprovedCallCommand extends CommandBase {
  readonly approvalId: string;
  /** Who approved it, by name, as the bot is told. */
  readonly by: string;

  constructor(props: CommandProps<RunApprovedCallCommand>) {
    super(props);
    this.approvalId = props.approvalId;
    this.by = props.by;
  }
}
