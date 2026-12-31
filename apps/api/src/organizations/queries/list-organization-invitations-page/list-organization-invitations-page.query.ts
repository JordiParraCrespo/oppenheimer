import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class ListOrganizationInvitationsPageQuery extends QueryBase {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly page: ListPageParams;

  constructor(props: { organizationId: OrganizationId; userId: UserId; page: ListPageParams }) {
    super();
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.page = props.page;
  }
}
