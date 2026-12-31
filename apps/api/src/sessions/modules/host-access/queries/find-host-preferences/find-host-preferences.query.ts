import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';

export class FindHostPreferencesQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly hostId: HostId,
  ) {
    super();
  }
}
