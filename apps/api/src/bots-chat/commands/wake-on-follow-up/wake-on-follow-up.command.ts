import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { FollowUpJob } from '../../domain/follow-ups/bot-follow-up.policy';

/**
 * A follow-up's job is due: look again, or expire it. Dispatched by the
 * `bot-check-backs` worker with the job its payload carries.
 */
export class WakeOnFollowUpCommand extends CommandBase {
  readonly job: FollowUpJob;

  constructor(props: CommandProps<WakeOnFollowUpCommand>) {
    super(props);
    this.job = props.job;
  }
}
