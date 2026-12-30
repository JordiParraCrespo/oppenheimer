import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class ListOrganizationsPageQuery extends QueryBase {
  readonly userId: string;
  readonly resourceScope: ResourceScope | undefined;
  readonly page: ListPageParams;

  constructor(props: {
    userId: string;
    resourceScope: ResourceScope | undefined;
    page: ListPageParams;
  }) {
    super();
    this.userId = props.userId;
    this.resourceScope = props.resourceScope;
    this.page = props.page;
  }
}
