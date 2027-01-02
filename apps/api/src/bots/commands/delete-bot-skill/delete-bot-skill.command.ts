import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class DeleteBotSkillCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly skillId: string;

  constructor(props: CommandProps<DeleteBotSkillCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.skillId = props.skillId;
  }
}
