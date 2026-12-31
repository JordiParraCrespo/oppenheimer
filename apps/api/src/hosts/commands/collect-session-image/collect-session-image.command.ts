import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';

export class CollectSessionImageCommand extends CommandBase {
  /** The host the assertion named — never a path segment. */
  readonly hostId: HostId;
  readonly commandId: string;

  constructor(props: CommandProps<CollectSessionImageCommand>) {
    super(props);
    this.hostId = props.hostId;
    this.commandId = props.commandId;
  }
}
