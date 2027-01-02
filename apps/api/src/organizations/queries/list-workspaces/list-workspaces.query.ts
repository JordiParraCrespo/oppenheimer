import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class ListWorkspacesQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly organizationId: OrganizationId | null;

  constructor(props: { headers: IncomingHttpHeaders; organizationId: OrganizationId | null }) {
    super();
    this.headers = props.headers;
    this.organizationId = props.organizationId;
  }
}
