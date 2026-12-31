import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class RemoveUserCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  /** The administrator asking, who may not be the account deleted. */
  readonly actorId: UserId;
  readonly userId: UserId;

  constructor(props: CommandProps<RemoveUserCommand>) {
    super(props);
    this.headers = props.headers;
    this.actorId = props.actorId;
    this.userId = props.userId;
  }
}
