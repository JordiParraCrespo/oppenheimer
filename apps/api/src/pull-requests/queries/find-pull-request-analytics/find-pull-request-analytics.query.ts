import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ProjectId, PullRequestAnalyticsRange } from '@oppenheimer/shared';

export class FindPullRequestAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: PullRequestAnalyticsRange;
  readonly timeZone: string;
  /** Narrows the watched repositories to the ones this project holds. */
  readonly projectId: ProjectId | null;

  constructor(props: {
    scope: AccessScope;
    range: PullRequestAnalyticsRange;
    timeZone: string;
    projectId?: ProjectId | null;
  }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
    this.timeZone = props.timeZone;
    this.projectId = props.projectId ?? null;
  }
}
