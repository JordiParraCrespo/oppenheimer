import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AutomationListFilter } from '../../domain/automation-read.types';

/** One page of every bot's routines in the workspace, for `/automations`. */
export class FindRoutinesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: Omit<AutomationListFilter, 'runTarget' | 'projectId'>;
  readonly page: number;
  readonly limit: number;

  constructor(props: {
    scope: AccessScope;
    filter: Omit<AutomationListFilter, 'runTarget' | 'projectId'>;
    page: number;
    limit: number;
  }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter;
    this.page = props.page;
    this.limit = props.limit;
  }
}
