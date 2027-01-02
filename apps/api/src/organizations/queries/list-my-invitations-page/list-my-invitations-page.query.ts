import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class ListMyInvitationsPageQuery extends QueryBase {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly resourceScope: ResourceScope | undefined;
  readonly page: ListPageParams;

  constructor(props: {
    email: string;
    emailVerified: boolean;
    resourceScope: ResourceScope | undefined;
    page: ListPageParams;
  }) {
    super();
    this.email = props.email;
    this.emailVerified = props.emailVerified;
    this.resourceScope = props.resourceScope;
    this.page = props.page;
  }
}
