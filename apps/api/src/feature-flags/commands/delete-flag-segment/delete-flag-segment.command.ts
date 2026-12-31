import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class DeleteFlagSegmentCommand extends CommandBase {
  readonly key: string;
  readonly actorId: UserId | null;
  readonly comment?: string;

  constructor(props: CommandProps<DeleteFlagSegmentCommand>) {
    super(props);
    this.key = props.key;
    this.actorId = props.actorId;
    this.comment = props.comment;
  }
}
