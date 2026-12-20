import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindBotGroupsQuery extends QueryBase {
  readonly scope: AccessScope;
  /** Only the groups whose name holds it. */
  readonly q?: string;
  /** 1-based. */
  readonly page: number;
  /** Groups per page. */
  readonly limit: number;

  constructor(props: { scope: AccessScope; q?: string; page?: number; limit: number }) {
    super();
    this.scope = props.scope;
    this.q = props.q;
    this.page = props.page ?? 1;
    this.limit = props.limit;
  }
}
