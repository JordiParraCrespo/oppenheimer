import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { PullRequestsQueryDto } from '@oppenheimer/shared';

/** The route's filter, and one repository a bot's tool may narrow to. */
export type FindPullRequestsFilter = PullRequestsQueryDto & { githubRepoId?: number };

export class FindPullRequestsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: FindPullRequestsFilter;

  constructor(props: { scope: AccessScope; filter: FindPullRequestsFilter }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter;
  }
}
