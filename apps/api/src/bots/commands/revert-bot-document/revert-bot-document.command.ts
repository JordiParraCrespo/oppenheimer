import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class RevertBotDocumentCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly name: string;
  /** The revision whose content becomes current again. */
  readonly revision: number;

  constructor(props: CommandProps<RevertBotDocumentCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.name = props.name;
    this.revision = props.revision;
  }
}
