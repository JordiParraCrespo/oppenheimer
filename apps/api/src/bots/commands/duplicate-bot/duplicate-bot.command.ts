import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** A copy of one of the caller's bots, set up as it is, with none of its history. */
export class DuplicateBotCommand extends CommandBase {
  /** The caller, recorded as the copy's creator and its documents' first author. */
  readonly scope: AccessScope;
  readonly botId: BotId;

  constructor(props: CommandProps<DuplicateBotCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
  }
}
