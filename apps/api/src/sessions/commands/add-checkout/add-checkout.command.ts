import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { AddCheckoutDto, SessionId } from '@oppenheimer/shared';

export class AddCheckoutCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;
  readonly input: AddCheckoutDto;

  constructor(props: CommandProps<AddCheckoutCommand>) {
    super(props);
    this.scope = props.scope;
    this.sessionId = props.sessionId;
    this.input = props.input;
  }
}
