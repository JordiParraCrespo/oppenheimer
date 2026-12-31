import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import type { HostSettingsChange } from '../../../../../hosts/application/settings/host-settings.port';

/** Change what a host lets bots do, for a bot the person asked, and wait for the result. */
export class SetHostSettingsCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly hostId: HostId;
  readonly change: HostSettingsChange;

  constructor(props: CommandProps<SetHostSettingsCommand>) {
    super(props);
    this.scope = props.scope;
    this.hostId = props.hostId;
    this.change = props.change;
  }
}
