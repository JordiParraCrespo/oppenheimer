import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AutomationId } from '@oppenheimer/shared';

export class FindAutomationQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly automationId: AutomationId;

  constructor(props: { scope: AccessScope; automationId: AutomationId }) {
    super();
    this.scope = props.scope;
    this.automationId = props.automationId;
  }
}
