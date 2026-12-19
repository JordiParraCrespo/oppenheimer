import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { TaskColumnFilter } from '../../database/task.repository.port';

export class FindTaskCountsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: TaskColumnFilter;
  /** The reader's day, `YYYY-MM-DD`: what overdue is counted against. */
  readonly today: string;

  constructor(props: { scope: AccessScope; filter: TaskColumnFilter; today: string }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter;
    this.today = props.today;
  }
}
