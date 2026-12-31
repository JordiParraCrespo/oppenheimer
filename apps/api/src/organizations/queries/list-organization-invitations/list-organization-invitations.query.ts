import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class ListOrganizationInvitationsQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly organizationId: OrganizationId;

  constructor(props: { headers: IncomingHttpHeaders; organizationId: OrganizationId }) {
    super();
    this.headers = props.headers;
    this.organizationId = props.organizationId;
  }
}
