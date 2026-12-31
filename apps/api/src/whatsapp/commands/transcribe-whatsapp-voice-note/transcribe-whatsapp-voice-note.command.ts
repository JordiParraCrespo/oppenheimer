import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

/**
 * Hear a voice note a linked number received: the turn the owner's voice note
 * queued dispatches it when it starts. Answers the note as the bot reads it:
 * its words, or why they could not be heard.
 */
export class TranscribeWhatsappVoiceNoteCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly accountId: string;
  /** The stored `whatsapp_message` row of the voice note. */
  readonly messageRowId: string;

  constructor(props: CommandProps<TranscribeWhatsappVoiceNoteCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.accountId = props.accountId;
    this.messageRowId = props.messageRowId;
  }
}
