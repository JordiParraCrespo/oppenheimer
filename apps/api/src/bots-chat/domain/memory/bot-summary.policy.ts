import type { BotMessageRole, BotTurnFailure } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import {
  BOT_HISTORY_TOKEN_BUDGET,
  estimateTokens,
  type HistoryMessage,
  historyEntry,
  isReadBack,
  SUMMARY_NOTE_PREFIX,
} from '../messages/bot-history.policy';
import { EARLIER_IMAGES_HEADROOM_TOKENS } from '../messages/bot-image.policy';
import { promptText } from '../tools/bot-prompt-text.policy';
import { neutraliseTags } from '../tools/bot-tool-text.policy';
import { isAccountFailure } from '../turns/bot-provider-hold.policy';

/** The longest summary kept (`bot_conversation_summary.content`); a longer one is cut. */
const BOT_SUMMARY_MAX_CHARS = 12_000;
export const BOT_SUMMARY_MAX = BOT_SUMMARY_MAX_CHARS;

/** A stored message the summary may fold: what it says, where it sits, and whether its turn is over. */
export interface SummarizableMessage extends HistoryMessage {
  id: string;
  createdAt: Date;
  /**
   * Whether the turn it belongs to has ended (completed, failed or
   * cancelled). A queued or running turn's messages are still to be read as
   * that turn's prompt and history, so nothing from one is ever folded.
   */
  turnEnded: boolean;
}

/**
 * When the messages the summary does not cover pass this many tokens, the
 * oldest of them are folded into it: the history budget less the room the
 * longest summary takes in it, so what the history drops (`botHistory`) has
 * already been folded. It was 1.5 times the budget, which left up to 12,000
 * tokens of conversation in neither the history nor the summary.
 */
export const BOT_SUMMARY_TRIGGER_TOKENS =
  BOT_HISTORY_TOKEN_BUDGET -
  estimateTokens(SUMMARY_NOTE_PREFIX) -
  Math.ceil(BOT_SUMMARY_MAX_CHARS / 4) -
  EARLIER_IMAGES_HEADROOM_TOKENS;

/**
 * A fold stops once this many tokens of messages are left uncovered: enough
 * of the newest to read word for word, and a fold of about 12,000 tokens, so
 * a summary is written every so many turns rather than on each one.
 */
export const BOT_SUMMARY_KEEP_TOKENS = (BOT_HISTORY_TOKEN_BUDGET * 3) / 8;

/**
 * The most one summarizing call folds. A conversation far past the trigger
 * (one older than summaries) is folded over several calls, each staging the
 * next, rather than in one request no model takes.
 */
export const BOT_SUMMARY_FOLD_MAX_TOKENS = 32_000;

/** The most uncovered messages one decision reads; a full read counts as past the trigger. */
export const BOT_SUMMARY_READ_MAX = 2_000;

/** What one summarizing call folds, and what stays uncovered after it. */
export interface SummaryPlan {
  /** The oldest uncovered messages, oldest first: what the call summarizes. */
  fold: SummarizableMessage[];
  /** The newest message folded: the summary's new cutoff. */
  through: SummarizableMessage;
  /** What is left of the foldable prefix after the fold, oldest first: what the next call weighs. */
  rest: SummarizableMessage[];
}

/**
 * Whether the conversation needs summarizing, and what to fold. `uncovered` is
 * every message after the summary's cutoff,
 * oldest first, as far as `BOT_SUMMARY_READ_MAX`.
 *
 * Only the foldable prefix counts: the messages up to the first one whose
 * turn has not ended. That one, and everything after it, is never folded or
 * skipped over, so the cutoff is always one unbroken prefix of ended turns
 * and a queued turn never meets its own message in the summary.
 *
 * Nothing is folded until that prefix passes `BOT_SUMMARY_TRIGGER_TOKENS`
 * (or the read came back full with no such stop); then the oldest are
 * folded until `BOT_SUMMARY_KEEP_TOKENS` are left. The bot's answers to the
 * last folded message are folded with it, so the history a turn is sent
 * never opens on an answer whose question is only in the summary, and so are
 * messages that share its instant. `BOT_SUMMARY_FOLD_MAX_TOKENS` bounds all
 * of it: when the cap is what stops the fold, the rest waits for the next
 * call, even if that splits an answer from its question or an instant. A
 * single message larger than the cap is folded alone, so a fold always moves
 * forward. An activity line counts and folds as the record the history
 * reads back (`activityText`).
 */
export function planSummary(uncovered: readonly SummarizableMessage[]): SummaryPlan | null {
  const history = uncovered.filter(isReadBack);
  const open = history.findIndex((message) => !message.turnEnded);
  const messages = open === -1 ? history : history.slice(0, open);
  const total = messages.reduce((sum, message) => sum + costOf(message), 0);
  const full = uncovered.length >= BOT_SUMMARY_READ_MAX && open === -1;
  if (messages.length === 0 || (total <= BOT_SUMMARY_TRIGGER_TOKENS && !full)) return null;
  let left = total;
  let folded = 0;
  let end = 0;
  const fits = (cost: number) => end === 0 || folded + cost <= BOT_SUMMARY_FOLD_MAX_TOKENS;
  const take = (cost: number) => {
    folded += cost;
    left -= cost;
    end += 1;
  };
  while (end < messages.length && left > BOT_SUMMARY_KEEP_TOKENS) {
    const cost = costOf(messages[end]);
    if (!fits(cost)) break;
    take(cost);
  }
  if (end === 0) return null;
  // What answered the last folded message goes with it, within the cap.
  const last = messages[end - 1];
  while (end < messages.length && staysWithFold(last, messages[end])) {
    const cost = costOf(messages[end]);
    if (!fits(cost)) break;
    take(cost);
  }
  return { fold: messages.slice(0, end), through: messages[end - 1], rest: messages.slice(end) };
}

/** How long a summary waits after a rate limit that named no reset. */
export const BOT_SUMMARY_RATE_LIMIT_WAIT_MS = 60_000;

/** The nearest reset worth waiting for: one sooner is as good as past by the time the job runs. */
const SOONEST_RESET = Duration.seconds(1);

/**
 * When a job the provider refused for rate may be tried again: the reset
 * it named, or `BOT_SUMMARY_RATE_LIMIT_WAIT_MS` from now when it named none,
 * one already past, or one less than `SOONEST_RESET` away.
 */
export function summaryRetryAt(resetAt: Date | null, now: Date): Date {
  const soonest = Time.fromDate(now).add(SOONEST_RESET).toDate();
  if (resetAt && resetAt >= soonest) return resetAt;
  return Time.fromDate(now).add(Duration.milliseconds(BOT_SUMMARY_RATE_LIMIT_WAIT_MS)).toDate();
}

/**
 * What a fold, or a job of the `bot-dreams` queue, that failed said about why: the kind of failure the provider's
 * refusal named, and the reset a rate limit named. Null when the failure was
 * not the model's (the database, an empty answer).
 */
export interface SummaryRefusal {
  failure: BotTurnFailure | null;
  resetAt?: Date | null;
}

/**
 * What a worker does with a job whose model call failed:
 * - `delay`: a rate limit, waited out until `until`, spending no attempt;
 * - `end`: a refusal no retry fixes, `isFinal` of that worker; nothing is
 *   written, and a later turn or day that owes the job stages it again
 *   (Sentry OPPENHEIMER-API-7, 2026-11-17);
 * - `retry`: anything else, to the queue's retries and, past them, the report.
 */
export type SummaryOutcome =
  | { kind: 'delay'; until: Date }
  | { kind: 'end'; failure: BotTurnFailure }
  | { kind: 'retry' };

export function summaryOutcome(
  refusal: SummaryRefusal | null,
  now: Date,
  isFinal: (failure: BotTurnFailure) => boolean = isAccountFailure,
): SummaryOutcome {
  if (refusal?.failure === 'rate_limit') {
    return { kind: 'delay', until: summaryRetryAt(refusal.resetAt ?? null, now) };
  }
  if (refusal?.failure && isFinal(refusal.failure)) {
    return { kind: 'end', failure: refusal.failure };
  }
  return { kind: 'retry' };
}

/** Who said a message, as the summarizer's transcript names them. */
const SPEAKERS: Partial<Record<BotMessageRole, string>> = {
  user: 'person',
  assistant: 'bot',
  event: 'oppenheimer',
  activity: 'bot_tool_calls',
};

/** What a message costs the history it is sent in: what `historyEntry` makes of it. */
function costOf(message: HistoryMessage): number {
  return estimateTokens(historyEntry(message).text);
}

/**
 * The summarizer's system prompt: what to keep, what to drop, and that the
 * conversation it reads is data. Run with the bot's own provider, model and
 * key, and no tools.
 */
export const BOT_SUMMARIZER_PROMPT = promptText('core/job-summary.system');

/** What the summarizer is asked: the summary so far, then the messages to fold into it. */
export function composeSummaryRequest(
  previous: string | null,
  fold: readonly SummarizableMessage[],
): string {
  const messages = fold
    .map((message) => {
      const speaker = SPEAKERS[message.role] ?? 'bot';
      return `<${speaker}>\n${escapeTags(historyEntry(message).text)}\n</${speaker}>`;
    })
    .join('\n');
  return promptText('core/job-summary.request', {
    previous: previous?.trim() ? escapeTags(previous.trim()) : '(none yet)',
    messages,
  });
}

/** The summary as kept: trimmed, and cut to `BOT_SUMMARY_MAX`. */
export function summaryContent(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > BOT_SUMMARY_MAX ? `${trimmed.slice(0, BOT_SUMMARY_MAX - 1)}…` : trimmed;
}

/**
 * A message cannot close the tag it sits in, and so cannot pose as the next
 * one: any closing spelling of the request's tags (any case, any spacing) is
 * neutralised. A tool call's answer comes from outside (a web page, a mail),
 * so it is the one most likely to try.
 */
function escapeTags(text: string): string {
  return neutraliseTags(text, [
    'summary_so_far',
    'messages',
    ...Object.values(SPEAKERS),
    'tool_calls',
  ]);
}

/**
 * Whether `next` goes into the fold with `last`, the message the fold would
 * end on: the turn that answered it (the bot's words and the tool calls
 * between them), and anything stored at the same instant. A fold never ends
 * between a question and its answer.
 */
function staysWithFold(last: SummarizableMessage, next: SummarizableMessage): boolean {
  return (
    next.role === 'assistant' ||
    next.role === 'activity' ||
    next.createdAt.getTime() === last.createdAt.getTime()
  );
}
