import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class ListMyInvitationsPageQuery extends QueryBase {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly page: ListPageParams;

  constructor(props: { email: string; emailVerified: boolean; page: ListPageParams }) {
    super();
    this.email = props.email;
    this.emailVerified = props.emailVerified;
    this.page = props.page;
  }
}
