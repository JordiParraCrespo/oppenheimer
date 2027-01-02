import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';

export class FindHostQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly hostId: HostId;

  constructor(props: { scope: AccessScope; hostId: HostId }) {
    super();
    this.scope = props.scope;
    this.hostId = props.hostId;
  }
}
