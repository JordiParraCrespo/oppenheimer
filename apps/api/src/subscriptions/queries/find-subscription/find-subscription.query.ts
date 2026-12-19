import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindSubscriptionQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly subscriptionId: string;

  constructor(props: { scope: AccessScope; subscriptionId: string }) {
    super();
    this.scope = props.scope;
    this.subscriptionId = props.subscriptionId;
  }
}
