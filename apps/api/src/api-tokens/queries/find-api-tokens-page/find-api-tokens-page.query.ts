import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ApiTokenListState } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindApiTokensPageQuery extends QueryBase {
  readonly userId: string;
  readonly state: ApiTokenListState | undefined;
  readonly page: ListPageParams;

  constructor(props: {
    userId: string;
    state: ApiTokenListState | undefined;
    page: ListPageParams;
  }) {
    super();
    this.userId = props.userId;
    this.state = props.state;
    this.page = props.page;
  }
}
