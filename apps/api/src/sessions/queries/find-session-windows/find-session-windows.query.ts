import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { SessionId } from '@oppenheimer/shared';

/** A session's terminal windows, asked of its runner now. */
export class FindSessionWindowsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;

  constructor(props: { scope: AccessScope; sessionId: SessionId }) {
    super();
    this.scope = props.scope;
    this.sessionId = props.sessionId;
  }
}
