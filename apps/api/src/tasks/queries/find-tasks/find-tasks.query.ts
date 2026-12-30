import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { TaskListFilter } from '../../database/task.repository.port';

export class FindTasksQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: TaskListFilter;
  readonly limit: number;
  /** The previous page's `meta.nextCursor`, as the client sent it. */
  readonly cursor?: string;

  constructor(props: {
    scope: AccessScope;
    filter: TaskListFilter;
    limit: number;
    cursor?: string;
  }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter;
    this.limit = props.limit;
    this.cursor = props.cursor;
  }
}
