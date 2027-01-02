import type {
  BotApprovalEvent,
  BotJobEvent,
  BotMessageEvent,
} from '@oppenheimer/shared/schemas/bot';
import type { BotMessageEntity } from '../bot-conversation.entity';

export type RoutineEvent = Extract<NonNullable<BotMessageEntity['event']>, { kind: 'routine' }>;

/**
 * Whether a routine's activity needs its owner, which is the only kind the
 * chat shows, as a line in the chat with why: a run that did not happen, or a pause they did
 * not make.
 */
export function routineNeedsOwner(event: RoutineEvent): boolean {
  if (event.activity === 'failed') return true;
  return event.activity === 'paused' && event.reason !== null && event.reason !== 'user';
}

/** Whether the job ended in a way the reader should look at. */
export function isJobFailure(event: BotJobEvent): boolean {
  return event.state !== 'succeeded';
}

/**
 * The kinds of event the chat does not draw: a turn folding what it read into
 * a summary is the engine's housekeeping, not something the reader acts on.
 * The export keeps it (`chat-export.ts`). `BotEventLine` draws only the rest
 * (`DrawnEventKind`), so a kind hidden here has no line to keep there.
 */
const HIDDEN_EVENT_KINDS = ['compaction'] as const satisfies readonly BotMessageEvent['kind'][];

/** An event kind the chat draws: every kind but `HIDDEN_EVENT_KINDS`. */
export type DrawnEventKind = Exclude<BotMessageEvent['kind'], (typeof HIDDEN_EVENT_KINDS)[number]>;

/** The one policy for what the chat draws: an event of any kind but a hidden one. */
export function isDrawnEvent(
  event: BotMessageEvent,
): event is Extract<BotMessageEvent, { kind: DrawnEventKind }> {
  return !(HIDDEN_EVENT_KINDS as readonly string[]).includes(event.kind);
}

/**
 * Whether the chat shows an event at all. A hidden kind never is, and of a
 * routine's activity only what needs the owner (a run that did not happen, a
 * pause they did not make): a routine's run reads as the bot writing to you,
 * with no line naming the routine above it, and a routine saved, changed,
 * paused or deleted is said by the bot or done by you on its tab. The export
 * keeps them all.
 */
export function isShownEvent(event: BotMessageEvent): boolean {
  if (!isDrawnEvent(event)) return false;
  return event.kind !== 'routine' || routineNeedsOwner(event);
}

/**
 * The kinds of event the chat draws only while its tool calls are shown: what
 * woke the bot under the hood (a followed session, pull request or task
 * moving, a look it asked for with `check_back`, a dream of its memory). The
 * bot reads them; the reader reads what the bot says of them, and finds the
 * events themselves in the activity panel beside the chat.
 * Hidden, its turn is opened
 * unseen, as a routine's run is, so a wake the bot answered with nothing to
 * say leaves no gap and one it replied to reads as the bot writing to you.
 */
const WAKE_EVENT_KINDS = [
  'task',
  'session',
  'pull_request',
  'check_back',
  'dream',
  'job',
] as const satisfies readonly BotMessageEvent['kind'][];

/**
 * An event that woke the bot under the hood: one of `WAKE_EVENT_KINDS`, a
 * run of its loop or a continuation of its goal. A loop or a goal that
 * stopped, ran out or paused is not: it comes outside any turn and needs the
 * reader, so it keeps its line.
 */
export function isWakeEvent(event: BotMessageEvent): boolean {
  if (event.kind === 'loop') return event.activity === 'ran';
  if (event.kind === 'goal') return event.activity === 'continued';
  return (WAKE_EVENT_KINDS as readonly string[]).includes(event.kind);
}

/**
 * Whether an approval's line is drawn: a call that went through is only
 * worth a line while the chat shows its tool calls (the wrench); a session it
 * reached is named over what the bot says next (`sessionThreads`). A denial, a
 * stop and a failure are always drawn: they changed what the bot did.
 */
export function showsApprovalLine(event: BotApprovalEvent, toolCallsShown: boolean): boolean {
  return toolCallsShown || event.outcome !== 'approved';
}

/** An approved call under way, as the chat draws it: what it does, and since when. */
export interface RunningApprovedCall {
  summary: string;
  since: Date;
}

/**
 * The approved calls still running, by the turn whose yes started them: a
 * `started` line whose `finished` line the chat does not hold yet. The turn
 * holds the call as its live line until the report lands.
 */
export function runningApprovedCalls(
  messages: readonly BotMessageEntity[],
): ReadonlyMap<string, RunningApprovedCall> {
  const finished = new Set<string>();
  const started: { turnId: string; approvalId: string; call: RunningApprovedCall }[] = [];
  for (const message of messages) {
    const { event, turnId } = message;
    if (event?.kind !== 'approval' || !event.approvalId) continue;
    if (event.stage === 'finished') finished.add(event.approvalId);
    if (event.stage === 'started' && turnId) {
      started.push({
        turnId,
        approvalId: event.approvalId,
        call: { summary: event.summary, since: message.createdAt },
      });
    }
  }
  return new Map(
    started
      .filter(({ approvalId }) => !finished.has(approvalId))
      .map(({ turnId, call }) => [turnId, call]),
  );
}
