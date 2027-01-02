import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';

export class GetInvitationQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly invitationId: string;
  readonly resourceScope: ResourceScope | undefined;

  constructor(props: {
    headers: IncomingHttpHeaders;
    invitationId: string;
    resourceScope: ResourceScope | undefined;
  }) {
    super();
    this.headers = props.headers;
    this.invitationId = props.invitationId;
    this.resourceScope = props.resourceScope;
  }
}
