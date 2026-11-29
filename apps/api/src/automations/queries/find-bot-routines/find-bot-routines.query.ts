import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

/** A bot's routines, with what their runs say. */
export class FindBotRoutinesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  /**
   * Whether the digests count skipped and expired runs too: the Routines tab's
   * history says why a routine did not run; the bot's own list reads the runs
   * that became turns.
   */
  readonly withSkips: boolean;

  constructor(props: { scope: AccessScope; botId: string; withSkips?: boolean }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.withSkips = props.withSkips ?? false;
  }
}
