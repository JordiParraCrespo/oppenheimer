import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostPreferencesChangeDto } from '@oppenheimer/shared';

export class UpdateHostPreferencesCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly hostId: string;
  readonly change: HostPreferencesChangeDto;

  constructor(props: CommandProps<UpdateHostPreferencesCommand>) {
    super(props);
    this.scope = props.scope;
    this.hostId = props.hostId;
    this.change = props.change;
  }
}
