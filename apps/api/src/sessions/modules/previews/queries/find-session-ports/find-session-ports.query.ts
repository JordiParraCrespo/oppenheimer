import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { SessionId } from '@oppenheimer/shared';

/** The ports a session's processes listen on, asked of its runner now. */
export class FindSessionPortsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;

  constructor(props: { scope: AccessScope; sessionId: SessionId }) {
    super();
    this.scope = props.scope;
    this.sessionId = props.sessionId;
  }
}
