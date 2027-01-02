import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, BotToolDecision, BotToolGroup } from '@oppenheimer/shared';

export class SetBotToolGroupDecisionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly group: BotToolGroup;
  readonly decision: BotToolDecision | 'default';

  constructor(props: CommandProps<SetBotToolGroupDecisionCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.group = props.group;
    this.decision = props.decision;
  }
}
