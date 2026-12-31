import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import type { BotJobEndedMessage } from '@oppenheimer/shared/protocol';

/** A host's `bot.job.ended`, as its link received it. The relay dispatches it. */
export class WakeOnJobEndCommand extends CommandBase {
  readonly hostId: HostId;
  readonly ended: BotJobEndedMessage;

  constructor(props: CommandProps<WakeOnJobEndCommand>) {
    super(props);
    this.hostId = props.hostId;
    this.ended = props.ended;
  }
}
