import type { IncomingHttpHeaders } from 'node:http';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';

export class RejectInvitationCommand extends CommandBase {
  readonly headers: IncomingHttpHeaders;
  readonly invitationId: string;
  readonly resourceScope: ResourceScope | undefined;

  constructor(props: CommandProps<RejectInvitationCommand>) {
    super(props);
    this.headers = props.headers;
    this.invitationId = props.invitationId;
    this.resourceScope = props.resourceScope;
  }
}
