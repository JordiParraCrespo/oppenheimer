import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class UploadAvatarCommand extends CommandBase {
  readonly userId: UserId;
  readonly buffer: Buffer;
  readonly mimeType: string;
  readonly size: number;

  constructor(props: CommandProps<UploadAvatarCommand>) {
    super(props);
    this.userId = props.userId;
    this.buffer = props.buffer;
    this.mimeType = props.mimeType;
    this.size = props.size;
  }
}
