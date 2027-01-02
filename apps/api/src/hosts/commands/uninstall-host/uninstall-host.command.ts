import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';

export class UninstallHostCommand extends CommandBase {
  readonly hostId: HostId;

  constructor(props: CommandProps<UninstallHostCommand>) {
    super(props);
    this.hostId = props.hostId;
  }
}
