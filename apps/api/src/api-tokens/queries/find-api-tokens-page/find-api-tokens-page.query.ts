import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ApiTokenListState, UserId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindApiTokensPageQuery extends QueryBase {
  readonly userId: UserId;
  readonly state: ApiTokenListState | undefined;
  readonly page: ListPageParams;

  constructor(props: {
    userId: UserId;
    state: ApiTokenListState | undefined;
    page: ListPageParams;
  }) {
    super();
    this.userId = props.userId;
    this.state = props.state;
    this.page = props.page;
  }
}
