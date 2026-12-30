import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindHostPreferencesQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly hostId: string,
  ) {
    super();
  }
}
