import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

/** One page of the caller's scheduled sends still waiting, soonest first. */
export class FindScheduledMailQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly limit: number;
  /** The previous page's `meta.nextCursor`, as the client sent it. */
  readonly cursor: string | undefined;

  constructor(props: { scope: AccessScope; limit: number; cursor?: string }) {
    super();
    this.scope = props.scope;
    this.limit = props.limit;
    this.cursor = props.cursor;
  }
}
