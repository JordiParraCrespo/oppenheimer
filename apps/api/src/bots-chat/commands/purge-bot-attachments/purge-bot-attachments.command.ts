import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Deletes the chat images no message carries that are past their day; the daily sweep raises it. */
export class PurgeBotAttachmentsCommand extends CommandBase {
  constructor(props: CommandProps<PurgeBotAttachmentsCommand> = {}) {
    super(props);
  }
}
