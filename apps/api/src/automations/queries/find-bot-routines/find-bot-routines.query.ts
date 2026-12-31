import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId, BotRoutineOrder } from '@oppenheimer/shared';

/**
 * One page of a bot's routines for its Routines tab, each with every run its
 * history shows: skipped and expired ones too, which say why a routine did
 * not run.
 */
export class FindBotRoutinesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly page: { page: number; limit: number; order: BotRoutineOrder };

  constructor(props: {
    scope: AccessScope;
    botId: BotId;
    page: { page: number; limit: number; order: BotRoutineOrder };
  }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.page = props.page;
  }
}
