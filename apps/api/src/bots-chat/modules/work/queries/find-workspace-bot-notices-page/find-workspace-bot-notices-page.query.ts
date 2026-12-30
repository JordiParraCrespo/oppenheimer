import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../../../config/list-page';

export class FindWorkspaceBotNoticesPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly page: ListPageParams;

  constructor(props: { scope: AccessScope; page: ListPageParams }) {
    super();
    this.scope = props.scope;
    this.page = props.page;
  }
}
