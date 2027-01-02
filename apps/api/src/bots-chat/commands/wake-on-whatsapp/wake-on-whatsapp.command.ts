import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import type { BotChannelCommand } from '../../domain/channels/bot-channel-turn.policy';

/**
 * The confirmed owner wrote to their linked number from their own, and
 * `botId` answers that chat at their message: a turn for
 * it, a fresh conversation (`new`), or the running turn stopped (`stop`).
 * Dispatched once per stored message.
 */
export class WakeOnWhatsappCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  /** The person who linked the number; the bot answers only its own maker. */
  readonly userId: UserId;
  /** The chat's bot at the message: the last switch's by name, or the number's default. */
  readonly botId: BotId;
  readonly whatsappAccountId: string;
  /** The owner's direct chat with the number, as its JID. */
  readonly chatId: string;
  /** The stored `whatsapp_message` row: the turn's key, and what the reply quotes. */
  readonly messageRowId: string;
  /** Its `whatsapp_message.seq`: where it falls in the chat. */
  readonly seq: string;
  /** The seq of the chat's last `/new` or switch at or before it, '0' for neither. */
  readonly conversationStartsAt: string;
  readonly command: BotChannelCommand;
  readonly text: string;
  /** A voice note with no caption: `text` is empty, and the turn's words are what it says. */
  readonly voiceNote: boolean;
  /** An image: the turn fetches it when it starts, and the bot sees it. */
  readonly image: boolean;
  /** The words of the earlier message it replies to, or null (`channelTurn`). */
  readonly repliesTo: string | null;

  constructor(props: CommandProps<WakeOnWhatsappCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.botId = props.botId;
    this.whatsappAccountId = props.whatsappAccountId;
    this.chatId = props.chatId;
    this.messageRowId = props.messageRowId;
    this.seq = props.seq;
    this.conversationStartsAt = props.conversationStartsAt;
    this.command = props.command;
    this.text = props.text;
    this.image = props.image;
    this.voiceNote = props.voiceNote;
    this.repliesTo = props.repliesTo;
  }
}
