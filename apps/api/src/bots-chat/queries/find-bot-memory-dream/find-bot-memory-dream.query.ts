import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** A bot's latest dream, for where its memory is shown. */
export class FindBotMemoryDreamQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: { scope: AccessScope; botId: BotId }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
