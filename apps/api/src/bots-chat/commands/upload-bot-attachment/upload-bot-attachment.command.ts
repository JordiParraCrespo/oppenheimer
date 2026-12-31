import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class UploadBotAttachmentCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly file: Buffer;
  /** The file's name as the browser gave it; only shown. */
  readonly name: string;

  constructor(props: CommandProps<UploadBotAttachmentCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.file = props.file;
    this.name = props.name;
  }
}
