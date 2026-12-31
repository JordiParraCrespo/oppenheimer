import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { PlatformRole, UserId } from '@oppenheimer/shared';

export class SetUserRoleCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly userId: UserId;
  readonly role: PlatformRole | PlatformRole[];

  constructor(props: CommandProps<SetUserRoleCommand>) {
    super(props);
    this.headers = props.headers;
    this.userId = props.userId;
    this.role = props.role;
  }
}
