import type { BotConversationEntity, BotMessageEntity } from '@oppenheimer/frontend-consumer';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import { Duration, Time } from '@oppenheimer/shared/time';
import { isWakeEvent } from '@/features/bots/lib/chat-turns';

/**
 * What came of a thing that reached the bot under the hood, as the activity
 * panel says it (`product/design/bots/quiet-wakes.md`):
 *
 * - `waiting`: its turn is queued behind other work;
 * - `working`: its turn runs now;
 * - `told`: its turn ended with words for the reader;
 * - `quiet`: its turn ended with nothing to say;
 * - `failed`: its turn failed;
 * - `stopped`: its turn was stopped;
 * - `noted`: it opened no turn (a dream, a loop's or goal's end): the line is all there is.
 */
export type WakeOutcome = 'waiting' | 'working' | 'told' | 'quiet' | 'failed' | 'stopped' | 'noted';

export interface WakeActivity {
  /** The message that carried the event: its id, its time. */
  message: BotMessageEntity;
  event: BotMessageEvent;
  outcome: WakeOutcome;
}

/** Whether an event is one the panel lists: a wake, or a routine's run. */
function listsEvent(event: BotMessageEvent): boolean {
  if (event.kind === 'routine') return event.activity === 'ran';
  return isWakeEvent(event);
}

/** What came of a wake, from its turn and whether the turn kept any of the bot's words. */
function outcomeOf(conversation: BotConversationEntity, message: BotMessageEntity): WakeOutcome {
  const turn = conversation.turns.find((candidate) => candidate.id === message.turnId);
  if (!turn) return message.turnId === null ? 'noted' : 'told';
  if (turn.status === 'queued') return 'waiting';
  if (turn.status === 'running') return 'working';
  if (turn.status === 'failed') return 'failed';
  if (turn.status === 'cancelled') return 'stopped';
  const spoke = conversation.messages.some(
    (candidate) =>
      candidate.turnId === turn.id &&
      candidate.role === 'assistant' &&
      candidate.content.trim() !== '',
  );
  return spoke ? 'told' : 'quiet';
}

/**
 * Everything that reached the bot under the hood in the conversation the
 * chat holds, newest first, each with what came of it. Only what the chat
 * has read is here: older pages come as the reader scrolls up.
 */
export function wakeActivityOf(conversation: BotConversationEntity): WakeActivity[] {
  const items: WakeActivity[] = [];
  for (const message of conversation.messages) {
    if (!message.event || !listsEvent(message.event)) continue;
    items.push({ message, event: message.event, outcome: outcomeOf(conversation, message) });
  }
  return items.reverse();
}

/** How the panel's Activity rows sum the last day up: a count per kind of thing. */
export interface WakeSummary {
  merged: number;
  pullRequests: number;
  sessionsDone: number;
  sessionsNeedInput: number;
  checkBacks: number;
  routineRuns: number;
  /** Jobs that finished, and those that did not (failed, cancelled, timed out, lost). */
  jobsDone: number;
  jobsFailed: number;
  other: number;
}

/**
 * The things of the last day, summed by kind; `now` is the reader's clock.
 * `items` is newest first, as `wakeActivityOf` answers it.
 */
export function summaryOf(items: readonly WakeActivity[], now: number): WakeSummary {
  const summary: WakeSummary = {
    merged: 0,
    pullRequests: 0,
    sessionsDone: 0,
    sessionsNeedInput: 0,
    checkBacks: 0,
    routineRuns: 0,
    jobsDone: 0,
    jobsFailed: 0,
    other: 0,
  };
  // A session counts once, by where its latest wake left it: one that asked
  // for input and then finished is done, not still waiting on the reader.
  const sessionsSeen = new Set<string>();
  const dayAgo = Time.fromEpochMilliseconds(now).subtract(Duration.days(1));
  for (const { event, message, outcome } of items) {
    if (Time.fromDate(message.createdAt).isBefore(dayAgo)) continue;
    if (event.kind === 'session') {
      if (sessionsSeen.has(event.sessionId)) continue;
      sessionsSeen.add(event.sessionId);
    }
    if (event.kind === 'pull_request') {
      if (event.event === 'pr_merged') summary.merged += 1;
      else summary.pullRequests += 1;
    } else if (event.kind === 'session') {
      if (event.state === 'requires_action') {
        // Asked for input, but its turn was stopped or failed: nothing waits on the reader.
        if (outcome !== 'stopped' && outcome !== 'failed') summary.sessionsNeedInput += 1;
      } else if (['completed', 'failed', 'cancelled', 'expired'].includes(event.state))
        summary.sessionsDone += 1;
      else summary.other += 1;
    } else if (event.kind === 'check_back') summary.checkBacks += 1;
    else if (event.kind === 'routine') summary.routineRuns += 1;
    else if (event.kind === 'job') {
      if (event.state === 'succeeded') summary.jobsDone += 1;
      else summary.jobsFailed += 1;
    } else summary.other += 1;
  }
  return summary;
}

/** How many wakes wait behind other work, and whether one runs now. */
export function nowOf(items: readonly WakeActivity[]): { waiting: number; working: boolean } {
  return {
    waiting: items.filter((item) => item.outcome === 'waiting').length,
    working: items.some((item) => item.outcome === 'working'),
  };
}

/**
 * When something happened or is due, as short as the reader needs: the time
 * alone on the reader's day, with the weekday otherwise. `today` and `other`
 * are the two formatters, made once by the caller.
 */
export function shortWhen(
  date: Date,
  now: number,
  today: Intl.DateTimeFormat,
  other: Intl.DateTimeFormat,
): string {
  return new Date(now).toDateString() === date.toDateString()
    ? today.format(date)
    : other.format(date);
}
