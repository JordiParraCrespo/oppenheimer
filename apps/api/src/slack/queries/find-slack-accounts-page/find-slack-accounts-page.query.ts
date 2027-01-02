import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindSlackAccountsPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId | undefined;
  readonly page: ListPageParams;

  constructor(props: { scope: AccessScope; botId: BotId | undefined; page: ListPageParams }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.page = props.page;
  }
}
