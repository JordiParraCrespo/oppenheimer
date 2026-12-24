import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ListPageParams } from '../../../config/list-page';

export class FindBotMemoryPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly page: ListPageParams;

  constructor(props: { scope: AccessScope; botId: string; page: ListPageParams }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.page = props.page;
  }
}
