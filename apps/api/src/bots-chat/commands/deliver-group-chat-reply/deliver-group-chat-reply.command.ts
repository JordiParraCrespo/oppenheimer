import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/**
 * Post a group chat member's answer to the room, and have the room's next
 * member answer; dispatched by the `bot-turns` worker from the job the end of
 * the turn staged.
 */
export class DeliverGroupChatReplyCommand extends CommandBase {
  /** The member's turn, ended. */
  readonly turnId: string;

  constructor(props: CommandProps<DeliverGroupChatReplyCommand>) {
    super(props);
    this.turnId = props.turnId;
  }
}
