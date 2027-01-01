import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import type {
  BotConversationEntity,
  BotMessageEntity,
  BotToolStep,
  BotTurnEntity,
} from '../bot-conversation.entity';
import { isShownEvent, isWakeEvent } from './bot-events';

/**
 * One turn as the chat draws it: what you said, then what the bot did with
 * it. A line that belongs to no turn (a routine's run that did not happen, a
 * pause its owner did not make) is a block of its own, with no turn and that one event in `asked`.
 */
export interface ChatTurnBlock {
  /** The turn's id, or the line's for one outside any turn: what React keys it by. */
  key: string;
  turnId: string | null;
  /** `undefined` only for a turn older than the page the API answered with. */
  turn: BotTurnEntity | undefined;
  /** What opened it: your message, or an event Oppenheimer told the bot for you. */
  asked: BotMessageEntity[];
  /** What the bot did, with any message you steered in while it worked where it took it. */
  answer: BotMessageEntity[];
  /** Whether an event the chat does not show opened it: a routine's run, which has no line. */
  openedUnseen?: boolean;
  /** The sessions whose wakes opened it, while the chat hides those wakes' lines. */
  about?: readonly SessionMention[];
}

/** A session a turn is about, with its name when a wake said it. */
export interface SessionMention {
  sessionId: string;
  name?: string;
}

/**
 * The conversation as blocks, in the order they happened: each turn's
 * messages under it, your message apart from the bot's work, and each line
 * outside any turn as a block of its own, keyed by its id. An event opens
 * its block either way. A message of yours after the bot's work began is
 * one you steered in while it worked: it stays in the answer, where the bot
 * took it. A message waiting behind the turn under way is left out: it shows
 * on the composer until its turn starts or the turn takes it. An event the
 * chat does not show (`isShownEvent`) is left out too, so a routine's turn
 * opens with what the bot says.
 */
export function chatTurns(conversation: BotConversationEntity): ChatTurnBlock[] {
  const waiting = new Set(conversation.waitingMessages.map((message) => message.turnId));
  const blocks = new Map<string, ChatTurnBlock>();
  const blockOf = (key: string, turnId: string | null) => {
    let block = blocks.get(key);
    if (!block) {
      const turn = turnId === null ? undefined : conversation.turn(turnId);
      block = { key, turnId, turn, asked: [], answer: [] };
      blocks.set(key, block);
    }
    return block;
  };
  for (const message of conversation.messages) {
    if (message.turnId && waiting.has(message.turnId)) continue;
    const shown = !message.event || isShownEvent(message.event);
    if (!shown && !message.turnId) continue;
    // A turn stands where its first message is, shown or not.
    const opening = !blocks.has(message.turnId ?? message.id);
    const block = blockOf(message.turnId ?? message.id, message.turnId);
    if (!shown) {
      if (opening) block.openedUnseen = true;
      continue;
    }
    const steered = message.role === 'user' && block.answer.length > 0;
    const opens = !steered && (message.role === 'user' || message.role === 'event');
    (opens ? block.asked : block.answer).push(message);
  }
  for (const turn of conversation.turns) if (!waiting.has(turn.id)) blockOf(turn.id, turn.id);
  return [...blocks.values()];
}

/** How long a turn ran, once it has ended; `null` for one that never started. */
export function turnDurationMs(turn: BotTurnEntity): number | null {
  if (!turn.startedAt || !turn.endedAt) return null;
  return turn.endedAt.getTime() - turn.startedAt.getTime();
}

/**
 * Where a turn is, as the chat says it: `queued` (waiting for its turn),
 * `thinking` (running, nothing on screen yet), `working` (running, something
 * on screen), or how it ended.
 */
export type TurnPhase = 'queued' | 'thinking' | 'working' | 'completed' | 'cancelled' | 'failed';

/** A turn's phase; `wrote` is whether anything of it is on screen yet (a reply, a tool call, live text). */
export function turnPhase(turn: BotTurnEntity, wrote: boolean): TurnPhase {
  if (turn.status === 'queued') return 'queued';
  if (turn.status === 'running') return wrote ? 'working' : 'thinking';
  return turn.status;
}

/**
 * The one decision of what a running turn's live line shows (`BotTurnLive`),
 * or `null` for none. With the tool calls shown: the running call, its
 * subagents and the turn's clock. Hidden, a messenger's "typing": the
 * thinking word alone, with no call named, no subagents and no clock, gone
 * once the bot's words stream in.
 */
export function liveLineFor(
  toolCallsShown: boolean,
  turn: {
    step: BotToolStep | undefined;
    subagents: Readonly<Record<string, readonly BotSubagentProgress[]>>;
    startedAt: Date | null;
    writing: boolean;
  },
): {
  step: BotToolStep | undefined;
  subagents: readonly BotSubagentProgress[] | undefined;
  since: Date | null;
} | null {
  if (!toolCallsShown) {
    return turn.writing ? null : { step: undefined, subagents: undefined, since: null };
  }
  return {
    step: turn.step,
    subagents: turn.step ? turn.subagents[turn.step.callId] : undefined,
    since: turn.startedAt,
  };
}

/**
 * A routine's run, or a task wake, with nothing to show while the chat hides
 * its tool calls: an event the chat draws no line for opened it, it
 * completed, and all it did was run tools that left nothing the reader sees
 * in full (a session to open, a draft). The chat leaves it out, so a routine
 * that checks every half hour and finds nothing leaves no gap. A run that
 * replied, failed, was stopped or is still running stays.
 */
export function isQuietRoutineRun(block: ChatTurnBlock, toolCallsShown: boolean): boolean {
  if (toolCallsShown || block.turn?.status !== 'completed') return false;
  return (
    block.openedUnseen === true &&
    block.asked.length === 0 &&
    block.answer.every(
      (message) => message.role === 'activity' && !message.steps.some(stepShowsWithToolsHidden),
    )
  );
}

/**
 * Whether a tool step made something the chat draws even while its tool
 * calls are hidden: a session to open (`sessionThreads`), a draft's card or a visual (`BotActivity`). A new
 * thing of that kind is a line here, so a run that made one is never hidden.
 */
function stepShowsWithToolsHidden(step: BotToolStep): boolean {
  return Boolean(step.sessionId || step.mailDraft || step.visual);
}

function isToolEvent(message: BotMessageEntity): boolean {
  return message.event ? isWakeEvent(message.event) : false;
}

/** The block as it reads while tool calls are hidden: without the lines only they show. */
function withoutToolEvents(block: ChatTurnBlock): ChatTurnBlock {
  if (!block.asked.some(isToolEvent)) return block;
  const asked = block.asked.filter((message) => !isToolEvent(message));
  const about = sessionsThatWoke(block.asked);
  return {
    ...block,
    asked,
    openedUnseen: block.openedUnseen || asked.length === 0,
    ...(about.length > 0 ? { about } : {}),
  };
}

/** Each followed session among the events, once, by the name it last had. */
export function sessionsThatWoke(messages: readonly BotMessageEntity[]): SessionMention[] {
  const sessions = new Map<string, SessionMention>();
  for (const { event } of messages) {
    if (event?.kind !== 'session') continue;
    sessions.set(event.sessionId, { sessionId: event.sessionId, name: event.sessionName });
  }
  return [...sessions.values()];
}

/**
 * The blocks the chat draws. While the tool calls are hidden, without the
 * events only they show (`isWakeEvent`), and without a quiet run, a
 * routine's or a wake's. The day and model markers are read between these,
 * so a change that happened on a hidden run shows on the next drawn turn.
 */
export function visibleTurns(
  blocks: readonly ChatTurnBlock[],
  toolCallsShown: boolean,
): ChatTurnBlock[] {
  if (toolCallsShown) return [...blocks];
  return blocks
    .map(withoutToolEvents)
    .filter((block) => !isQuietRoutineRun(block, false) && !isEmptyLine(block));
}

/**
 * A line outside any turn whose only event the quiet chat hides (a dream,
 * which runs overnight): nothing is left to draw, and a block with nothing
 * in it has no time, so the day marker before the next turn would be lost
 * and a chat of only such lines would read as blank, not empty.
 */
function isEmptyLine(block: ChatTurnBlock): boolean {
  return block.turnId === null && block.asked.length === 0 && block.answer.length === 0;
}

/**
 * Whether the chat greets instead of drawing a transcript: nothing it would
 * draw, and nothing older to scroll up to. Read on the blocks it draws, so a
 * chat of only lines the quiet chat hides (an overnight dream) greets
 * rather than reading blank.
 */
export function greets(blocks: readonly ChatTurnBlock[], hasOlder: boolean): boolean {
  return blocks.length === 0 && !hasOlder;
}

/**
 * The last thing the bot said among `messages`, in words: its answer, after
 * what it said on the way. None while it has said nothing, or only shown images.
 */
export function lastSaid(messages: readonly BotMessageEntity[]): BotMessageEntity | undefined {
  return messages.filter(({ role, content }) => role === 'assistant' && content.trim()).at(-1);
}

/**
 * What Retry sends again: the last thing you said in the newest turn, once
 * that turn has ended (answered, stopped or failed). Only the newest:
 * retrying an older one would answer a question the chat has moved past.
 */
export function retryContent(blocks: readonly ChatTurnBlock[]): string | null {
  const last = newestTurn(blocks);
  if (!last?.turn || last.turn.isActive) return null;
  const asked = last.asked.at(-1);
  // An image is sent once; a message that carried some is written again, not retried.
  if (!asked?.content || asked.attachments.length > 0) return null;
  return asked.content;
}

/** The newest block that is a turn: a routine's line after it does not take Retry away. */
export function newestTurn(blocks: readonly ChatTurnBlock[]): ChatTurnBlock | undefined {
  for (let index = blocks.length - 1; index >= 0; index--) {
    if (blocks[index]?.turnId) return blocks[index];
  }
  return undefined;
}

/** When a turn was asked: your first message in it, else the turn's own start. */
function askedAt(block: ChatTurnBlock): Date | undefined {
  return block.asked[0]?.createdAt ?? block.turn?.createdAt;
}

/**
 * The markers before a turn (AI Elements' Marker): the day, when it is not
 * the day the turn before was asked on; the model, when the turn runs on
 * another than the turn before and the tool calls are shown (the quiet
 * chat names no model, as it names none in a trail). The first turn has
 * neither.
 */
export function markersBefore(
  blocks: readonly ChatTurnBlock[],
  index: number,
  toolCallsShown: boolean,
): { day: Date | null; model: BotTurnEntity | null } {
  const block = blocks[index];
  const previous = index > 0 ? blocks[index - 1] : undefined;
  if (!block || !previous) return { day: null, model: null };
  const at = askedAt(block);
  const before = askedAt(previous);
  const day = at && before && at.toDateString() !== before.toDateString() ? at : null;
  const { turn } = block;
  const prior = previous.turn;
  const model =
    toolCallsShown &&
    turn &&
    prior &&
    (turn.model !== prior.model || turn.provider !== prior.provider)
      ? turn
      : null;
  return { day, model };
}

/**
 * The id of the newest message you sent, which a new send replaces. Only the
 * live window's count: a message of yours in an older page the reader
 * scrolled up into was never just sent, even where the window holds none.
 */
export function newestSentId(
  blocks: ChatTurnBlock[],
  older: ReadonlySet<string> = new Set(),
): string | undefined {
  for (let index = blocks.length - 1; index >= 0; index--) {
    const asked = blocks[index]?.asked ?? [];
    for (let at = asked.length - 1; at >= 0; at--) {
      const message = asked[at];
      if (message?.role === 'user') return older.has(message.id) ? undefined : message.id;
    }
  }
  return undefined;
}
