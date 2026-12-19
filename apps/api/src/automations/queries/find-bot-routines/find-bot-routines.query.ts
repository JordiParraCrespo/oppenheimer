import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotRoutineOrder } from '@oppenheimer/shared';

/** A bot's routines, with what their runs say: one page of them, or every one when no page is asked. */
export class FindBotRoutinesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  /**
   * Whether the digests count skipped and expired runs too: the Routines tab's
   * history says why a routine did not run; the bot's own list reads the runs
   * that became turns.
   */
  readonly withSkips: boolean;
  /** The Routines tab's page; the bot's own tools read every routine. */
  readonly page: { page: number; limit: number; order: BotRoutineOrder } | null;

  constructor(props: {
    scope: AccessScope;
    botId: string;
    withSkips?: boolean;
    page?: { page: number; limit: number; order: BotRoutineOrder };
  }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.withSkips = props.withSkips ?? false;
    this.page = props.page ?? null;
  }
}
