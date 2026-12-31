import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindUserRolesPageQuery extends QueryBase {
  readonly userId: UserId;
  readonly organizationId: OrganizationId | null;
  readonly page: ListPageParams;

  constructor(props: {
    userId: UserId;
    organizationId: OrganizationId | null;
    page: ListPageParams;
  }) {
    super();
    this.userId = props.userId;
    this.organizationId = props.organizationId;
    this.page = props.page;
  }
}
