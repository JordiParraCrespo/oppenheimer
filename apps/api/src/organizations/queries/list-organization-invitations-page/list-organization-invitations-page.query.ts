import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class ListOrganizationInvitationsPageQuery extends QueryBase {
  readonly organizationId: string;
  readonly page: ListPageParams;

  constructor(props: { organizationId: string; page: ListPageParams }) {
    super();
    this.organizationId = props.organizationId;
    this.page = props.page;
  }
}
