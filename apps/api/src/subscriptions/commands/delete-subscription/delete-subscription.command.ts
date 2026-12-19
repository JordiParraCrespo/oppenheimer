import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

export class DeleteSubscriptionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly subscriptionId: string;

  constructor(props: CommandProps<DeleteSubscriptionCommand>) {
    super(props);
    this.scope = props.scope;
    this.subscriptionId = props.subscriptionId;
  }
}
