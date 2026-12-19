import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UpdateSubscriptionDto } from '@oppenheimer/shared';

export class UpdateSubscriptionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly subscriptionId: string;
  readonly changes: UpdateSubscriptionDto;

  constructor(props: CommandProps<UpdateSubscriptionCommand>) {
    super(props);
    this.scope = props.scope;
    this.subscriptionId = props.subscriptionId;
    this.changes = props.changes;
  }
}
