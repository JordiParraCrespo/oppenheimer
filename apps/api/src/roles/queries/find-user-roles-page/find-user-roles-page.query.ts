import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindUserRolesPageQuery extends QueryBase {
  readonly userId: string;
  readonly organizationId: string | null;
  readonly page: ListPageParams;

  constructor(props: { userId: string; organizationId: string | null; page: ListPageParams }) {
    super();
    this.userId = props.userId;
    this.organizationId = props.organizationId;
    this.page = props.page;
  }
}
