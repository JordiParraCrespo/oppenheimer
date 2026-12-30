import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindSoleBotsByNameQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly names: readonly string[];
  /** Whose bots the names are looked up among. */
  readonly createdByUserId: string;

  constructor(props: { scope: AccessScope; names: readonly string[]; createdByUserId: string }) {
    super();
    this.scope = props.scope;
    this.names = props.names;
    this.createdByUserId = props.createdByUserId;
  }
}
