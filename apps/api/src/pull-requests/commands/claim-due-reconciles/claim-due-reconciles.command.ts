import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Queues the reconcile of every watched repository due one; the sync's one-minute tick raises it. */
export class ClaimDueReconcilesCommand extends CommandBase {
  readonly now: Date;

  constructor(props: CommandProps<ClaimDueReconcilesCommand>) {
    super(props);
    this.now = props.now;
  }
}
