import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import type { TelegramOwnerCommand } from '../telegram-inbound.policy';

/**
 * The owner of a Telegram bot wrote to it in their direct chat, and an
 * Oppenheimer bot answers there: raised once per stored message, in the
 * transaction that stored it. `command` is what the message asks: a turn
 * (`message`), a fresh conversation (`new`), or the running turn to stop
 * (`stop`). The aggregate is the Telegram account.
 */
export class TelegramOwnerWroteDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  /** The person who owns the Telegram bot: the turn is theirs. */
  readonly userId: UserId;
  readonly answeringBotId: BotId;
  readonly chatId: string;
  /** Telegram's id of the message, unique in its chat: what the reply answers. */
  readonly messageId: string;
  /**
   * The id of the owner's last `/new` in the chat at or before this message,
   * '0' for none: the conversation the message belongs to starts there.
   */
  readonly conversationStartsAt: string;
  readonly command: TelegramOwnerCommand;
  /** What they wrote; empty for a command. */
  readonly text: string;
  /**
   * The words of the earlier message of the chat this one replies to (quoted
   * on Telegram), or null: the bot answers about that message. Absent on
   * events staged before 2026-11-29.
   */
  readonly repliesTo?: string | null;

  constructor(props: DomainEventProps<TelegramOwnerWroteDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.answeringBotId = props.answeringBotId;
    this.chatId = props.chatId;
    this.messageId = props.messageId;
    this.conversationStartsAt = props.conversationStartsAt;
    this.command = props.command;
    this.text = props.text;
    this.repliesTo = props.repliesTo ?? null;
  }
}
