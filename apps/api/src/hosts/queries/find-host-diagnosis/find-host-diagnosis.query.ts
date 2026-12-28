import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindHostDiagnosisQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly hostId: string,
  ) {
    super();
  }
}
