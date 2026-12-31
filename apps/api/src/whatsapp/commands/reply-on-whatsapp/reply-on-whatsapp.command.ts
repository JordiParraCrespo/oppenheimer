import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * Send an Oppenheimer bot's answer in the chat it was asked in on the linked
 * number it answers on (the owner's own chat, or a chat the number allows):
 * the reply to the message it answers, quoting it, not a
 * tool's send, so it asks nothing and counts against no daily limit (only the
 * host's own send budget).
 */
export class ReplyOnWhatsappCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly accountId: string;
  /** The chat, as its JID: the owner's, or one the number allows. */
  readonly chatId: string;
  /** The stored `whatsapp_message` row it answers, quoted; null to send it on its own. */
  readonly replyToRowId: string | null;
  readonly text: string;
  /** The Oppenheimer bot that wrote it: it must still be the chat's bot. */
  readonly botId: BotId;
  /**
   * Set to send the answer as one voice note saying `text` (a contact turn
   * that answers by voice, `BotVoiceReplyResolver`), through the same checks.
   */
  readonly voice?: { audio: Buffer; seconds: number };

  constructor(props: CommandProps<ReplyOnWhatsappCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.accountId = props.accountId;
    this.chatId = props.chatId;
    this.replyToRowId = props.replyToRowId;
    this.text = props.text;
    this.botId = props.botId;
    this.voice = props.voice;
  }
}
