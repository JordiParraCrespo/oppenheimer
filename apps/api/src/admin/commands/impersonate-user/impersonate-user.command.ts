import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class ImpersonateUserCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly userId: UserId;

  constructor(props: CommandProps<ImpersonateUserCommand>) {
    super(props);
    this.headers = props.headers;
    this.userId = props.userId;
  }
}
