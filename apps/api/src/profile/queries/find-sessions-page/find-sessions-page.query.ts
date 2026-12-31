import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindSessionsPageQuery extends QueryBase {
  readonly userId: UserId;
  readonly page: ListPageParams;

  constructor(props: { userId: UserId; page: ListPageParams }) {
    super();
    this.userId = props.userId;
    this.page = props.page;
  }
}
