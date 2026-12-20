import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { TaskStatus } from '@oppenheimer/shared';
import type { TaskColumnFilter } from '../../database/task.repository.port';

export class FindTaskColumnQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly status: TaskStatus;
  readonly filter: TaskColumnFilter;
  readonly limit: number;
  /** The previous page's `meta.nextCursor`, as the client sent it. */
  readonly cursor?: string;

  constructor(props: {
    scope: AccessScope;
    status: TaskStatus;
    filter: TaskColumnFilter;
    limit: number;
    cursor?: string;
  }) {
    super();
    this.scope = props.scope;
    this.status = props.status;
    this.filter = props.filter;
    this.limit = props.limit;
    this.cursor = props.cursor;
  }
}
