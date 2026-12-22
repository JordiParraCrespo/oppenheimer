import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class ListWorkspacesPageQuery extends QueryBase {
  readonly organizationId: string | null;
  readonly page: ListPageParams;

  constructor(props: { organizationId: string | null; page: ListPageParams }) {
    super();
    this.organizationId = props.organizationId;
    this.page = props.page;
  }
}
