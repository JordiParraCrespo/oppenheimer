import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class FindBotJobLogQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly jobId: string;

  constructor(props: { scope: AccessScope; botId: BotId; jobId: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.jobId = props.jobId;
  }
}
