import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ProjectListFilter } from '../../database/project.repository.port';

export class FindProjectsQuery extends QueryBase {
  readonly scope: AccessScope;
  /** Retired projects are left out unless the caller is looking at the history. */
  readonly filter: ProjectListFilter;
  /** Projects per page. */
  readonly limit: number;
  /** The previous page's `nextCursor`; absent for the first page. */
  readonly cursor?: string;

  constructor(props: {
    scope: AccessScope;
    filter?: ProjectListFilter;
    limit: number;
    cursor?: string;
  }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter ?? {};
    this.limit = props.limit;
    this.cursor = props.cursor;
  }
}
