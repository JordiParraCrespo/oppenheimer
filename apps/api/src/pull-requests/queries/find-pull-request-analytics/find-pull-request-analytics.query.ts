import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { PullRequestAnalyticsRange } from '@oppenheimer/shared';

export class FindPullRequestAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: PullRequestAnalyticsRange;
  readonly timeZone: string;

  constructor(props: { scope: AccessScope; range: PullRequestAnalyticsRange; timeZone: string }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
    this.timeZone = props.timeZone;
  }
}
