import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class ListWorkspacesQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly organizationId: OrganizationId | undefined;

  constructor(props: { headers: IncomingHttpHeaders; organizationId: OrganizationId | undefined }) {
    super();
    this.headers = props.headers;
    this.organizationId = props.organizationId;
  }
}
