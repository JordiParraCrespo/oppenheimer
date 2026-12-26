import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindSlackAccountsPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string | undefined;
  readonly page: ListPageParams;

  constructor(props: { scope: AccessScope; botId: string | undefined; page: ListPageParams }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.page = props.page;
  }
}
