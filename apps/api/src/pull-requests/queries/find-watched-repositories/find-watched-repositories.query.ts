import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { FindRepositoriesQueryDto } from '@oppenheimer/shared';

/** One page of the repositories the caller can watch, narrowed as the request asks. */
export class FindWatchedRepositoriesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: FindRepositoriesQueryDto;

  constructor(props: { scope: AccessScope; filter: FindRepositoriesQueryDto }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter;
  }
}
