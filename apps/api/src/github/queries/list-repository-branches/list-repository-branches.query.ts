import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class ListRepositoryBranchesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly installationId: string;
  /** GitHub's own repository id — what the picker has and a checkout records. */
  readonly githubRepoId: number;
  /** Read GitHub now rather than reuse the last minute's listing: a picker opening. */
  readonly fresh: boolean;

  constructor(props: {
    scope: AccessScope;
    installationId: string;
    githubRepoId: number;
    fresh?: boolean;
  }) {
    super();
    this.scope = props.scope;
    this.installationId = props.installationId;
    this.githubRepoId = props.githubRepoId;
    this.fresh = props.fresh ?? true;
  }
}
