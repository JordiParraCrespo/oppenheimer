import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { MilestoneListFilter } from '../../database/milestone.repository.port';

export class FindMilestonesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: MilestoneListFilter;
  /** Milestones per page. */
  readonly limit: number;
  /** The previous page's `nextCursor`; absent for the first page. */
  readonly cursor?: string;

  constructor(props: {
    scope: AccessScope;
    filter?: MilestoneListFilter;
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
