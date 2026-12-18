import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotHomeBackupMessage } from '@oppenheimer/shared/protocol';

/** A host's `bot.home.backup`, as its link received it. The relay dispatches it. */
export class RecordBotHomeBackupCommand extends CommandBase {
  readonly hostId: string;
  readonly backup: BotHomeBackupMessage;

  constructor(props: CommandProps<RecordBotHomeBackupCommand>) {
    super(props);
    this.hostId = props.hostId;
    this.backup = props.backup;
  }
}
