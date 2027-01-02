import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class FindBotMemoryFactQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly factId: string;

  constructor(props: { scope: AccessScope; botId: BotId; factId: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.factId = props.factId;
  }
}
