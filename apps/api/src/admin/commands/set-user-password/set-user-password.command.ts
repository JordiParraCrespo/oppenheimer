import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class SetUserPasswordCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly userId: UserId;
  readonly newPassword: string;

  constructor(props: CommandProps<SetUserPasswordCommand>) {
    super(props);
    this.headers = props.headers;
    this.userId = props.userId;
    this.newPassword = props.newPassword;
  }
}
