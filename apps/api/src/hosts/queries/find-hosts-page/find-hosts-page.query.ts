import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindHostsPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly includeUnpaired: boolean;
  readonly page: ListPageParams;

  constructor(props: { scope: AccessScope; includeUnpaired: boolean; page: ListPageParams }) {
    super();
    this.scope = props.scope;
    this.includeUnpaired = props.includeUnpaired;
    this.page = props.page;
  }
}
