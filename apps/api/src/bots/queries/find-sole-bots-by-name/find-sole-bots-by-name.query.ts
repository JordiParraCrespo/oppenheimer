import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class FindSoleBotsByNameQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly names: readonly string[];
  /** Whose bots the names are looked up among. */
  readonly createdByUserId: UserId;

  constructor(props: { scope: AccessScope; names: readonly string[]; createdByUserId: UserId }) {
    super();
    this.scope = props.scope;
    this.names = props.names;
    this.createdByUserId = props.createdByUserId;
  }
}
