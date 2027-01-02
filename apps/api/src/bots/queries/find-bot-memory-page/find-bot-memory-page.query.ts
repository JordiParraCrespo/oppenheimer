import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId, BotMemoryOrder } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';

export class FindBotMemoryPageQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly order: BotMemoryOrder;
  readonly page: ListPageParams;

  constructor(props: {
    scope: AccessScope;
    botId: BotId;
    order: BotMemoryOrder;
    page: ListPageParams;
  }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.order = props.order;
    this.page = props.page;
  }
}
