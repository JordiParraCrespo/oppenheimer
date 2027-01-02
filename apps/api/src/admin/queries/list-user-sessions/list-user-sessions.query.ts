import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class ListUserSessionsQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly userId: UserId;

  constructor(props: { headers: IncomingHttpHeaders; userId: UserId }) {
    super();
    this.headers = props.headers;
    this.userId = props.userId;
  }
}
