import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { AutomationId } from '@oppenheimer/shared';

export class PauseAutomationCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly automationId: AutomationId;

  constructor(props: CommandProps<PauseAutomationCommand>) {
    super(props);
    this.scope = props.scope;
    this.automationId = props.automationId;
  }
}
