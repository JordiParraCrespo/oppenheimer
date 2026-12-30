import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindCalendarEventsPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: { from: string; to: string };
  readonly page: ListPageParams;

  constructor(props: {
    scope: AccessScope;
    range: { from: string; to: string };
    page: ListPageParams;
  }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
    this.page = props.page;
  }
}
