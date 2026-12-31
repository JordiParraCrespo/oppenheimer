import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { AdminUpdateUserDto, UserId } from '@oppenheimer/shared';

export class AdminUpdateUserCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly userId: UserId;
  readonly data: AdminUpdateUserDto;

  constructor(props: CommandProps<AdminUpdateUserCommand>) {
    super(props);
    this.headers = props.headers;
    this.userId = props.userId;
    this.data = props.data;
  }
}
