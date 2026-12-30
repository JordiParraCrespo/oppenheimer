import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotApprovalStatus } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindWorkspaceBotApprovalsPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly status: BotApprovalStatus;
  readonly page: ListPageParams;

  constructor(props: { scope: AccessScope; status: BotApprovalStatus; page: ListPageParams }) {
    super();
    this.scope = props.scope;
    this.status = props.status;
    this.page = props.page;
  }
}
