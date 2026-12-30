import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindBotComputerFileQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly path: string;

  constructor(props: { scope: AccessScope; botId: string; path: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.path = props.path;
  }
}
