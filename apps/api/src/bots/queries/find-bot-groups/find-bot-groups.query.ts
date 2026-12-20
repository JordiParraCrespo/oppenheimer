import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindBotGroupsQuery extends QueryBase {
  readonly scope: AccessScope;
  /** Only the groups whose name holds it. */
  readonly q?: string;
  /** Only these groups. */
  readonly ids?: readonly string[];
  /** Only the groups of these names, in any case. */
  readonly names?: readonly string[];
  /** 1-based. */
  readonly page: number;
  /** Groups per page. */
  readonly limit: number;

  constructor(props: {
    scope: AccessScope;
    q?: string;
    ids?: readonly string[];
    names?: readonly string[];
    page?: number;
    limit: number;
  }) {
    super();
    this.scope = props.scope;
    this.q = props.q;
    this.ids = props.ids;
    this.names = props.names;
    this.page = props.page ?? 1;
    this.limit = props.limit;
  }
}
