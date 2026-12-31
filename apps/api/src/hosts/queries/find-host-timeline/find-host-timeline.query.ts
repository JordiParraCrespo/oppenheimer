import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import type { TimelineCursor } from '../../domain/inventory/host-metadata.types';

export class FindHostTimelineQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly hostId: HostId;
  readonly before: TimelineCursor | null;
  readonly limit: number;

  constructor(props: {
    scope: AccessScope;
    hostId: HostId;
    before: TimelineCursor | null;
    limit: number;
  }) {
    super();
    this.scope = props.scope;
    this.hostId = props.hostId;
    this.before = props.before;
    this.limit = props.limit;
  }
}
