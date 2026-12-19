import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { CreateSubscriptionDto } from '@oppenheimer/shared';

export class CreateSubscriptionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly userId: string;
  readonly input: CreateSubscriptionDto;

  constructor(props: CommandProps<CreateSubscriptionCommand>) {
    super(props);
    this.scope = props.scope;
    this.userId = props.userId;
    this.input = props.input;
  }
}
