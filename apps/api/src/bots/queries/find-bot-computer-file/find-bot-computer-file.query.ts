import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class FindBotComputerFileQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly path: string;

  constructor(props: { scope: AccessScope; botId: BotId; path: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.path = props.path;
  }
}
