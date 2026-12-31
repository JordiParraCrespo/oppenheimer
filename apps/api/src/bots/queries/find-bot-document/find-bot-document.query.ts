import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class FindBotDocumentQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly name: string;

  constructor(props: { scope: AccessScope; botId: BotId; name: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.name = props.name;
  }
}
