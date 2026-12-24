import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindSessionsPageQuery extends QueryBase {
  readonly userId: string;
  readonly page: ListPageParams;

  constructor(props: { userId: string; page: ListPageParams }) {
    super();
    this.userId = props.userId;
    this.page = props.page;
  }
}
