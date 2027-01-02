import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  BOT_MESSAGE_IMAGES_MAX,
  BOT_MESSAGE_ROLES,
  type BotAttachment,
  type BotId,
  type BotMailDraft,
  type BotMessageEvent,
  type BotMessageRole,
  type BotSubagentRun,
  isReactionEmoji,
  type OrganizationId,
  type SessionId,
  type Visual,
} from '@oppenheimer/shared';
import type { BotRateLimit } from '../turns/bot-rate-limit.policy';
import type { BotStepOutcome } from './bot-step-outcome.policy';

/** One tool call in an activity line, as the chat opens it to. */
export interface BotToolStep {
  callId: string;
  name: string;
  /** The call's input as the model sent it. */
  input: unknown;
  /** What it answered, cut to `BOT_TOOL_OUTPUT_MAX`; null while it runs. */
  output: string | null;
  isError: boolean;
  /** The session the call reached (`BotToolAnswer.sessionId`), for the chat to name and open; null for any other. */
  sessionId: SessionId | null;
  /** The children a `delegate` call ran, as they ended; null for any other call, and while it runs. */
  subagents: BotSubagentRun[] | null;
  /**
   * Why an asking call ran without a card, as the chat says it: "Always
   * allowed for acme/docs" (a standing grant) or the owner's rule that let it;
   * null when it asked, or never had to.
   */
  allowedBy: string | null;
  /** The draft a mail call saved, for the chat's card; null for any other call. */
  mailDraft: BotMailDraft | null;
  /** The visual a `show_visual` call drew, checked, for the chat's card; null for any other call. */
  visual: Visual | null;
  /**
   * The system that was limiting our requests when the call ended, and until
   * when (`bot-rate-limit.policy.ts`); null when no limit stopped it. A
   * limited step is not an error: `isError` is false on it.
   */
  rateLimit: BotRateLimit | null;
  /**
   * What became of a call that did not do its work, or may not have
   * (`bot-step-outcome.policy.ts`); null when it did, while it runs, for an
   * error that only its output says, and when `rateLimit` says it.
   */
  outcome: BotStepOutcome | null;
}

/** How much of a tool's answer a message keeps: enough to read, never a whole page. */
export const BOT_TOOL_OUTPUT_MAX = 2_000;

/**
 * Media a message of yours carries that is read only when its turn starts:
 * the words the turn is asked replace the message's placeholder then, with
 * the images it turned out to be (`BotOpeningMediaResolver`). One reader per
 * kind: a WhatsApp voice note is heard, a WhatsApp image fetched to be seen.
 */
export const BOT_PENDING_MEDIA_KINDS = ['whatsapp_voice_note', 'whatsapp_image'] as const;
export type BotPendingMediaKind = (typeof BOT_PENDING_MEDIA_KINDS)[number];

export interface BotPendingMedia {
  kind: BotPendingMediaKind;
  /**
   * The words of the earlier message it was sent as a reply to: reading the
   * media replaces the opening, so the quote waits here and goes back before
   * what the media says (`withQuote`). Absent for none.
   */
  quote?: string;
}

export interface BotMessageProps {
  organizationId: OrganizationId;
  botId: BotId;
  /**
   * The conversation it belongs to (`bot_conversation`): its turn's, or the
   * bot's console chat, whose id is the bot's own, when left out.
   */
  conversationId?: string;
  /**
   * The turn it belongs to; null only for an event that happened outside any
   * turn, such as a routine changed on its tab.
   */
  turnId: string | null;
  role: BotMessageRole;
  /** The text: yours, or the bot's. Empty for an activity line. */
  content: string;
  /** An activity line's calls, in the order they ran; empty otherwise. */
  steps: BotToolStep[];
  /** Its place in its turn, from 0. */
  position: number;
  /** What an event says happened, for the chat; an event has one, nothing else does. */
  event?: BotMessageEvent | null;
  /**
   * The images a message carries: yours, sent with it,
   * or the bot's, shown with `show_image`; none on any other.
   */
  attachments?: readonly BotAttachment[];
  /** Media still to read before the turn this message opens is asked it; null once read. */
  pendingMedia?: BotPendingMedia | null;
  /** Your reaction to it, one emoji; null for none. Only a message of yours or the bot's has one. */
  reaction?: string | null;
  /** The bot's reaction to a message of yours, one emoji (its `react` tool); null for none. */
  botReaction?: string | null;
}

/** Whose reaction to a message it is: yours, or the bot's. */
export type BotMessageReactionField = 'reaction' | 'botReaction';

/** One thing the chat draws. */
export class BotMessageEntity extends AggregateRoot<BotMessageProps> {
  /**
   * The reactions set on this copy, and only those: of yours and the bot's made
   * at once, each writes its own and never puts the other's old one back.
   */
  private readonly reacted = new Set<BotMessageReactionField>();

  static create(create: CreateEntityProps<BotMessageProps>): BotMessageEntity {
    return new BotMessageEntity(create);
  }

  static createNew(props: BotMessageProps): BotMessageEntity {
    const message = new BotMessageEntity({ id: randomUUID(), props });
    message.validate();
    return message;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get botId(): BotId {
    return this.props.botId;
  }
  get conversationId(): string {
    return this.props.conversationId ?? this.props.botId;
  }
  get turnId(): string | null {
    return this.props.turnId;
  }

  /**
   * What its pending media says, once its turn read it: the message's words
   * from then on, in the chat and in every later turn's history, and the
   * images it carries (a WhatsApp image, stored as the chat's own), with
   * nothing left pending.
   */
  read(words: string, images: readonly BotAttachment[] = []): void {
    this.props.content = words;
    this.props.attachments = [...this.attachments, ...images];
    this.props.pendingMedia = null;
    this.validate();
  }
  get role(): BotMessageRole {
    return this.props.role;
  }
  get content(): string {
    return this.props.content;
  }
  get steps(): BotToolStep[] {
    return this.props.steps;
  }
  get position(): number {
    return this.props.position;
  }
  get event(): BotMessageEvent | null {
    return this.props.event ?? null;
  }
  get attachments(): readonly BotAttachment[] {
    return this.props.attachments ?? [];
  }
  get pendingMedia(): BotPendingMedia | null {
    return this.props.pendingMedia ?? null;
  }
  get reaction(): string | null {
    return this.props.reaction ?? null;
  }

  get botReaction(): string | null {
    return this.props.botReaction ?? null;
  }

  /** The reactions this copy set, for the write that stores them. */
  get editedReactions(): ReadonlySet<BotMessageReactionField> {
    return this.reacted;
  }

  /** The bot's reaction to this message of yours, replacing its one before; null takes it back. */
  reactAsBot(emoji: string | null): void {
    const before = this.props.botReaction ?? null;
    this.props.botReaction = emoji;
    try {
      this.validate();
    } catch (error) {
      this.props.botReaction = before;
      throw error;
    }
    this.reacted.add('botReaction');
  }

  /** Whether the chat lets you react to it: a message of yours or the bot's words. */
  get reactable(): boolean {
    return this.props.role === 'user' || this.props.role === 'assistant';
  }

  /** Your reaction, replacing the one before (one at a time); null takes it back. */
  react(emoji: string | null): void {
    const before = this.props.reaction ?? null;
    this.props.reaction = emoji;
    try {
      this.validate();
    } catch (error) {
      this.props.reaction = before;
      throw error;
    }
    this.reacted.add('reaction');
  }

  public validate(): void {
    const { props } = this;
    if (!props.organizationId || !props.botId) {
      throw new ArgumentNotProvidedException('A message belongs to a bot');
    }
    if (!props.turnId && props.role !== 'event') {
      throw new ArgumentNotProvidedException('Only an event stands outside a turn');
    }
    if (!BOT_MESSAGE_ROLES.includes(props.role)) {
      throw new ArgumentInvalidException(`${props.role} is not a message role`);
    }
    if ((props.role === 'event') !== Boolean(props.event)) {
      throw new ArgumentInvalidException('An event says what happened, and only an event does');
    }
    const attachments = props.attachments ?? [];
    if (attachments.length > 0 && !carriesImages(props)) {
      throw new ArgumentInvalidException(
        'Only a message of yours, the bot’s or another bot’s carries images',
      );
    }
    if (attachments.length > BOT_MESSAGE_IMAGES_MAX) {
      throw new ArgumentInvalidException('A message carries at most BOT_MESSAGE_IMAGES_MAX images');
    }
    const pending = props.pendingMedia ?? null;
    if (pending && (props.role !== 'user' || !BOT_PENDING_MEDIA_KINDS.includes(pending.kind))) {
      throw new ArgumentInvalidException('Only a message of yours carries media still to read');
    }
    const reaction = props.reaction ?? null;
    if (reaction !== null && !this.reactable) {
      throw new ArgumentInvalidException('Only a message of yours or the bot’s takes a reaction');
    }
    if (reaction !== null && !isReactionEmoji(reaction)) {
      throw new ArgumentInvalidException('A reaction is one emoji');
    }
    const botReaction = props.botReaction ?? null;
    if (botReaction !== null && props.role !== 'user') {
      throw new ArgumentInvalidException('The bot reacts only to a message of yours');
    }
    if (botReaction !== null && !isReactionEmoji(botReaction)) {
      throw new ArgumentInvalidException('A reaction is one emoji');
    }
    if (props.role !== 'activity' && !props.content && attachments.length === 0) {
      throw new ArgumentInvalidException('A message says something');
    }
  }
}

/**
 * Whether a message may carry images: yours, the bot's (`show_image`), or
 * another bot's message to this one (`message_bot`/`ask_bot` with
 * `image_ids`), whose copies are the receiving bot's own.
 */
function carriesImages(props: BotMessageProps): boolean {
  if (props.role === 'user' || props.role === 'assistant') return true;
  return props.role === 'event' && props.event?.kind === 'bot_message';
}
