import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';

export class ListWorkspaceMembersQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly workspaceId: string;
  readonly resourceScope: ResourceScope | undefined;

  constructor(props: {
    headers: IncomingHttpHeaders;
    workspaceId: string;
    resourceScope: ResourceScope | undefined;
  }) {
    super();
    this.headers = props.headers;
    this.workspaceId = props.workspaceId;
    this.resourceScope = props.resourceScope;
  }
}
