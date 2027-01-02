import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ResourceScope, UserId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class ListOrganizationsPageQuery extends QueryBase {
  readonly userId: UserId;
  readonly resourceScope: ResourceScope | undefined;
  readonly page: ListPageParams;

  constructor(props: {
    userId: UserId;
    resourceScope: ResourceScope | undefined;
    page: ListPageParams;
  }) {
    super();
    this.userId = props.userId;
    this.resourceScope = props.resourceScope;
    this.page = props.page;
  }
}
