import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { WorkMilestonesQueryDto } from '@oppenheimer/shared';

/** One page of the Work tab's open milestones (`GET /plan/analytics/milestones`). */
export class FindWorkMilestonesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly request: WorkMilestonesQueryDto;

  constructor(props: { scope: AccessScope; request: WorkMilestonesQueryDto }) {
    super();
    this.scope = props.scope;
    this.request = props.request;
  }
}
