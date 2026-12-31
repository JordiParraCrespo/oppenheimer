import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** The owner's undo of a tidy-up: the facts the latest dream replaced come back. */
export class UndoBotMemoryDreamCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: CommandProps<UndoBotMemoryDreamCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
