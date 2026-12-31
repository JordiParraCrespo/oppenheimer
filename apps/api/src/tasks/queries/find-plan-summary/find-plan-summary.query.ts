import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ProjectId } from '@oppenheimer/shared';

/**
 * Where each project stands (`summarizePlan` in `@oppenheimer/shared/plan`), for a
 * reader outside the console: the agents' tools ask it on the query bus. The
 * console computes the same summary over the lists it already holds; there is no
 * HTTP route.
 */
export class FindPlanSummaryQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly projectId?: ProjectId;
  /** The viewer's calendar day, `YYYY-MM-DD`: what is overdue depends on where they are. */
  readonly today: string;

  constructor(props: { scope: AccessScope; projectId?: ProjectId; today: string }) {
    super();
    this.scope = props.scope;
    this.projectId = props.projectId;
    this.today = props.today;
  }
}
