import type { IncomingHttpHeaders } from 'node:http';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class ListUserSessionsPageQuery extends QueryBase {
  readonly headers: IncomingHttpHeaders;
  readonly userId: string;
  readonly page: ListPageParams;

  constructor(props: { headers: IncomingHttpHeaders; userId: string; page: ListPageParams }) {
    super();
    this.headers = props.headers;
    this.userId = props.userId;
    this.page = props.page;
  }
}
