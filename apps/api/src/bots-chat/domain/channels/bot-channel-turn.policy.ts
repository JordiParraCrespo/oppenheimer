import {
  type BotAttachment,
  type BotChannelOrigin,
  type BotId,
  type BotTurnLane,
  type BotTurnOrigin,
  isChannelOrigin,
  parseBotSlashCommand,
} from '@oppenheimer/shared';
import type { TelegramOwnerCommand } from '../../../telegram/domain/telegram-inbound.policy';
import type { WhatsappWakingCommand } from '../../../whatsapp/domain/whatsapp-inbound.policy';
import { BotMessageEntity, type BotPendingMedia } from '../messages/bot-message.entity';
import { maySteer } from '../turns/bot-steer.policy';
import { type BotContactChat, BotTurnEntity } from '../turns/bot-turn.entity';
import { peelReplyMarks } from './bot-reply-mark.policy';

/** The kinds of conversation held outside every channel: the console's own chat with a bot. */
export const OFF_CHANNEL_CONVERSATION_KINDS = ['console'] as const;

/** What the owner's message asks of the chat's bot, on any channel; WhatsApp answers its `help` itself. */
export type BotChannelCommand = WhatsappWakingCommand | TelegramOwnerCommand;

/** What a channel turn takes from the bot it wakes: everything but where it runs. */
export type ChannelTurnProps = Omit<
  Parameters<typeof BotTurnEntity.queue>[0],
  'origin' | 'sourceKey' | 'lane' | 'conversationId'
>;

/**
 * The turn a message on a channel queues, the owner's or a contact's: in the
 * owner lane, as the owner, in the chat's own conversation, opened by what
 * they wrote as their message. It is the owner's own direct chat, so it is
 * theirs as a console message is: the bot's tools and memory. The channel
 * names its origin and the key that makes the message one turn, and any
 * media the turn reads when it starts.
 *
 * Words alone are sent as a steer: written while the bot works on the chat's
 * last request, they reach it at its next tool call, so it can answer in
 * between and carry on (`takesSteer`), instead of waiting for the work to
 * end. Media and images wait for a turn of their own, which reads them when
 * it starts, and so does an explicit reply to an earlier message: its
 * opening quotes that message (`quoting`), which is what it answers.
 */
export function channelTurn(
  props: ChannelTurnProps,
  message: {
    origin: BotChannelOrigin;
    sourceKey: string;
    conversationId: string;
    text: string;
    pendingMedia?: BotPendingMedia | null;
    /** The images it came with, stored already; claimed for it when the turn is queued. */
    attachments?: readonly BotAttachment[];
    /**
     * A contact's message, in one person's chat or a group's: the turn is a
     * contact's (`turnReach`), and steers nothing.
     */
    contact?: BotContactChat;
    /**
     * The words of the earlier message it is an explicit reply to (quoted on
     * the channel), or null: it is about that message, not a correction of
     * the request being worked on, so it waits for a turn of its own. A voice
     * note or an image carries it with its pending media; a `/command` opens
     * as written.
     */
    repliesTo?: string | null;
  },
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  const contact = message.contact ?? null;
  const attachments = message.attachments ?? [];
  const quote = message.repliesTo?.trim() || null;
  // A voice note's or an image's opening is replaced by what the media says
  // when the turn reads it, so its quote waits with the media
  // (`BotOpeningMediaResolver` puts it back). A skill's `/command`, read from
  // the opening's start, opens as written, a photo's caption included.
  const command = parseBotSlashCommand(message.text) !== null;
  const pendingMedia =
    message.pendingMedia && quote && !command
      ? { ...message.pendingMedia, quote }
      : message.pendingMedia;
  const repliesTo = !message.pendingMedia && !command ? quote : null;
  const turn = BotTurnEntity.queue({
    ...props,
    conversationId: message.conversationId,
    origin: message.origin,
    lane: 'owner',
    sourceKey: message.sourceKey,
    steer:
      contact === null &&
      quote === null &&
      !message.pendingMedia &&
      maySteer(true, message.text, attachments.length),
    contact,
  });
  const opening = BotMessageEntity.createNew({
    organizationId: props.organizationId,
    botId: props.botId,
    conversationId: message.conversationId,
    turnId: turn.id,
    role: 'user',
    content: repliesTo === null ? message.text : quoting(repliesTo, message.text),
    steps: [],
    position: 0,
    pendingMedia: pendingMedia ?? null,
    attachments,
  });
  return { turn, opening };
}

/**
 * The opening of an explicit reply on a channel: the message it replies to as
 * a quote, then what was written, the way the chat showed it.
 */
function quoting(repliesTo: string, text: string): string {
  const quote = repliesTo
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return `${quote}\n\n${text}`;
}

/** What a read media message says, after the message it replied to when it was a reply. */
export function withQuote(words: string, quote: string | undefined): string {
  return quote ? quoting(quote, words) : words;
}

/**
 * Whether a turn sends what it writes to its chat as it goes: the owner's own
 * message on a channel. Each block of text the bot writes before it calls a
 * tool ("On it, checking your sessions") goes out then, so the person hears
 * from it at once rather than when the work is done, and the turn's end sends
 * only what came after its last call. Any other channel turn (an answer to
 * the bot's ask of another) still answers once, at its end, and so does a
 * contact's: a group reads what is sent, so nothing a turn wrote on its way
 * there (what it found, how it went about it) reaches it.
 */
export function sendsAsItGoes(turn: {
  origin: BotTurnOrigin;
  lane: BotTurnLane;
  contact?: BotContactChat | null;
}): boolean {
  return isChannelOrigin(turn.origin) && turn.lane === 'owner' && !turn.contact;
}

/** One stored line of a turn, as the reply at its end reads it. */
export interface ChannelTurnLine {
  role: 'assistant' | 'activity';
  content: string;
}

/**
 * Where a turn that sends as it goes sends: a stored activity line is a run
 * of tool calls beginning, and what the bot wrote before it goes out then.
 * The one boundary both the sends along the way (`SaidAsItGoes`) and the
 * turn's end (`unsentTexts`) cut at.
 */
function startsToolRun(line: { role: string }): boolean {
  return line.role === 'activity';
}

/**
 * The texts a channel turn's end still owes its chat, in order: every text
 * the bot wrote, or, for a turn that sent as it went (`sendsAsItGoes`), the
 * ones after its last run of tool calls, the earlier ones having gone out
 * when that run began.
 */
export function unsentTexts(lines: readonly ChannelTurnLine[], asItGoes: boolean): string[] {
  let from = 0;
  if (asItGoes) {
    for (const [index, line] of lines.entries()) if (startsToolRun(line)) from = index + 1;
  }
  return lines
    .slice(from)
    .filter((line) => line.role === 'assistant')
    .map((line) => line.content);
}

/**
 * What a turn that sends as it goes owes its chat while it runs: one short
 * acknowledgement per message of the person's, not a running commentary.
 * What the bot wrote before its first run of tool calls goes out once that
 * run begins (`startsToolRun`); what it writes between later runs stays in
 * the console, until a message the person steered in (`steered`) is owed
 * its own line. Texts stay owed until a send is confirmed (`sent`), so one
 * that did not go (the host offline a moment) goes with the next run; a text
 * the turn stored twice (a model call retried after it) goes once. The
 * `[replaces]` mark is never sent (`peelReplyMarks`).
 */
export class SaidAsItGoes {
  private owed: string[] = [];
  private acknowledged = false;

  /** A line the turn stored: the words to send now, or null. */
  stored(line: { role: string; content: string }): string | null {
    if (line.role === 'assistant') {
      const text = peelReplyMarks(line.content).text.trim();
      if (text && !this.acknowledged && !this.owed.includes(text)) this.owed.push(text);
    } else if (startsToolRun(line) && this.owed.length > 0) return this.owed.join('\n\n');
    return null;
  }

  /** The words `stored` handed out went to the chat: this message has had its line. */
  sent(): void {
    this.owed = [];
    this.acknowledged = true;
  }

  /** The person's message reached the turn mid-work: the bot's next line before a call answers it. */
  steered(): void {
    this.owed = [];
    this.acknowledged = false;
  }
}

/** What a contact is told when their turn failed: never why, which is the owner's to read. */
export const CONTACT_FAILED_LINE = 'Sorry, I can’t answer that right now.';

/**
 * What a contact's turn sends back when it ends: its last text, a fixed line
 * when it failed, and nothing when it ended with nothing to say or kept out
 * (it opens with `SILENT_REPLY_MARK`, read by `peelReplyMarks`; an aside
 * after the mark was never written for the group either). A contact, or a
 * whole group, never reads why a turn failed (a key refused, a provider or
 * database error) nor a pointer to the owner's console.
 */
export function contactReplyOf(turn: { status: string }, texts: readonly string[]): string | null {
  if (turn.status === 'failed') return CONTACT_FAILED_LINE;
  const last = [...texts].reverse().find((text) => text.trim()) ?? null;
  return last === null || peelReplyMarks(last).silent ? null : last;
}

/** What a channel's chat is told when its turn ended on a Needs input card, before the card's address. */
export const APPROVAL_WAITING_LINE = 'Waiting for your approval in Oppenheimer:';

/** What a channel's chat is told when its turn ended on a form or questions, before the card's address. */
export const ANSWERS_WAITING_LINE = 'Waiting for your answers in Oppenheimer:';

/** The turn each open card of a chat waits for. */
interface WaitingCards {
  approval: { turnId: string } | null;
  form: { turnId: string } | null;
  questions: { turnId: string } | null;
}

/**
 * The line a channel turn owes when it ended on a card of its own: a Needs
 * input card (an approval, a page to share among them), a form or questions. A card is
 * answered in the console, never from the chat, so the line points at the
 * bot there (`consoleOrigin`). The approval comes first, since a turn ends on
 * its first card. Null when the bot's waiting cards, if any, are another
 * turn's.
 */
export function waitingCardNoticeOf(
  turn: { id: string; botId: BotId },
  waiting: WaitingCards,
  consoleOrigin: string,
): string | null {
  const line = waitingLineOf(turn.id, waiting);
  if (!line) return null;
  return `${line} ${consoleOrigin.replace(/\/+$/, '')}/bots/${turn.botId}`;
}

function waitingLineOf(turnId: string, { approval, form, questions }: WaitingCards): string | null {
  if (approval?.turnId === turnId) return APPROVAL_WAITING_LINE;
  const asksForAnswers = form?.turnId === turnId || questions?.turnId === turnId;
  return asksForAnswers ? ANSWERS_WAITING_LINE : null;
}

/**
 * What a channel's turn (Telegram, WhatsApp, Slack) sends back when it ends:
 * its last text, or, with none, what happened to it, so the person on their
 * phone is never left without an answer; then the `notice` it owes, if any
 * (`waitingCardNoticeOf`). A turn that answered with a reaction alone
 * (`reacted`, the reaction landed on the person's message), or with text
 * that is only emoji after it, owes nothing more: the empty string, which
 * sends nothing (the owner's word, 2026-12-20).
 */
export function channelReplyOf(
  turn: { status: string; error: string | null },
  texts: readonly string[],
  notice: string | null = null,
  reacted = false,
): string {
  const written = [...texts].reverse().find((text) => text.trim()) ?? null;
  // After a reaction, text with no words ("👍" again) would be the reaction twice.
  const last = reacted && written && !/[\p{L}\p{N}]/u.test(written) ? null : written;
  if (turn.status === 'failed') {
    return `I could not finish that: ${turn.error ?? 'the turn failed.'}`;
  }
  if (last && notice) return `${last}\n\n${notice}`;
  if (last) return last;
  if (notice) return notice;
  if (turn.status === 'cancelled') return 'Stopped.';
  if (reacted) return '';
  return 'Done, with nothing to say here. The console has the details.';
}

/**
 * Whether an owner's channel turn said its answer replaces the one held back
 * before it (`REPLACES_HELD_MARK`, on any text it wrote).
 */
export function replacesHeld(texts: readonly string[]): boolean {
  return texts.some((text) => peelReplyMarks(text).replaces);
}

/** An owner's channel reply as the chat reads it: the `[replaces]` mark off. */
export function withoutHeldMark(reply: string): string {
  return peelReplyMarks(reply).replaces ? peelReplyMarks(reply).text : reply;
}

/**
 * The answers held back before a turn that its delivery releases, oldest
 * first. A turn's answer is held when the person wrote again before it went
 * (`BotHeldReplyResolver`); `links` walk back from the turn being delivered,
 * each the answer held for the turn after it and whether that later turn
 * said it replaces it. An answer nobody replaced goes before the later one,
 * so an unrelated follow-up never swallows it; a replaced one is never sent.
 */
export function releasedHeldReplies(
  links: readonly { held: string; replacedByNext: boolean }[],
): string[] {
  return links
    .filter((link) => !link.replacedByNext && link.held !== '')
    .map((link) => link.held)
    .reverse();
}

/** A channel conversation's start in a chat, and the bot it is with. */
export interface ChannelConversationStart {
  id: string;
  botId: BotId;
  /**
   * The message it starts at, in the chat's order, as text: Telegram's id or
   * `whatsapp_message.seq`, either of which passes a JavaScript number.
   */
  startsAt: string;
}

/**
 * Which conversation a message of a channel's chat belongs to: `latest` is
 * the chat's latest start at or before the message (the asking bot's first
 * when two start there), `startsAt` the chat's last start the messages name
 * at or before it ('0' for none: the owner's `/new`, or on WhatsApp a switch
 * to a bot by name). The latest start, when it is no earlier than that and
 * is this bot's, holds the message. Otherwise a start is owed: there, or at
 * the message itself when the latest start is another bot's (the chat was
 * answered by another and back), so this bot starts afresh. Positions are
 * compared as numbers, never as text.
 */
export function channelConversationFor(
  latest: ChannelConversationStart | null,
  startsAt: string,
  messageId: string,
  botId: BotId,
): { use: string } | { start: string } {
  const current = latest && BigInt(latest.startsAt) >= BigInt(startsAt) ? latest : null;
  if (current?.botId === botId) return { use: current.id };
  return { start: current ? messageId : startsAt };
}
