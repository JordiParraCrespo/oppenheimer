import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

/**
 * Every live routine of one bot, for the bot's own chat tools: the runs that
 * became turns, and each webhook routine's URL. Unpaged because a bot's tools
 * find a routine by id among all of them.
 */
export class FindEveryBotRoutineQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;

  constructor(props: { scope: AccessScope; botId: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
