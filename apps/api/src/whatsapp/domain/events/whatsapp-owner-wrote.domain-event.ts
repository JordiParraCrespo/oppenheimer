import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import type { WhatsappWakingCommand } from '../whatsapp-inbound.policy';

/**
 * The confirmed owner of a linked number wrote to it from their own number, and
 * an Oppenheimer bot answers that chat: raised once per stored message, in the
 * transaction that stored it. `command` is what the message asks: a turn
 * (`message`), a fresh conversation (`new`), or the running turn to stop
 * (`stop`). The aggregate is the WhatsApp account.
 */
export class WhatsappOwnerWroteDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  /** The person who linked the number: the turn is theirs. */
  readonly userId: UserId;
  readonly accountId: string;
  /** The owner's direct chat with the number, as its JID. */
  readonly chatId: string;
  /** The stored `whatsapp_message` row: the turn's key, and what the reply quotes. */
  readonly messageRowId: string;
  /** Its `whatsapp_message.seq`: where it falls in the chat. */
  readonly seq: string;
  /**
   * The chat's bot at this message: the bot of the last switch by name at
   * or before it, or the number's default.
   */
  readonly botId: BotId;
  /**
   * The seq the message's conversation starts at: the later of the owner's
   * last `/new` and the last switch at or before it, '0' for neither.
   */
  readonly conversationStartsAt: string;
  /** Whether the conversation starts at this very message (a `/new`, or a switch with words). */
  readonly startsHere: boolean;
  readonly command: WhatsappWakingCommand;
  /** What they wrote, without a switch's "Name:" prefix; empty for a command. */
  readonly text: string;
  /**
   * A voice note with no caption: `text` is empty, and the wake hears it
   * (`TranscribeWhatsappVoiceNoteCommand`) before the bot reads it.
   */
  readonly voiceNote: boolean;
  /**
   * The message is an image (its caption, or `[image]`, is `text`): the turn
   * fetches it from the host and the bot sees it.
   */
  readonly image: boolean;
  /**
   * The words of the earlier message of the chat this one replies to (quoted
   * on WhatsApp), or null: the bot answers about that message. Absent on
   * events staged before 2026-11-29.
   */
  readonly repliesTo?: string | null;

  constructor(props: DomainEventProps<WhatsappOwnerWroteDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.accountId = props.accountId;
    this.chatId = props.chatId;
    this.messageRowId = props.messageRowId;
    this.seq = props.seq;
    this.botId = props.botId;
    this.conversationStartsAt = props.conversationStartsAt;
    this.startsHere = props.startsHere;
    this.command = props.command;
    this.text = props.text;
    this.image = props.image;
    this.voiceNote = props.voiceNote;
    this.repliesTo = props.repliesTo ?? null;
  }
}
