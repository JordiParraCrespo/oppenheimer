import { classify } from './session-chat-entries';
import { type ChatStart, startOf } from './session-chat-start';
import { ledgerOf } from './session-chat-tasks';
import { buildTurns, lastModel } from './session-chat-turns';
import type { ChatTurn } from './session-chat-types';

/** One line of the transcript: as the host sent it, and read. */
interface TranscriptLine {
  raw: string;
  entry: unknown;
}

/**
 * The conversation read so far and the turns it makes. The turns a later
 * prompt has closed are built once and kept by identity: a build makes
 * only the open turn again, so a long conversation costs each line the
 * length of its last turn, not of the whole transcript. A result that lands
 * on a closed turn's call (a background command that finished after the
 * next prompt), or a replay that differs, opens the turns from there again.
 */
export class Transcript {
  private lines: TranscriptLine[] = [];
  /** The first line no build has read yet. */
  private unread = 0;
  private closed: ChatTurn[] = [];
  /** The line each closed turn starts at, to build again from one of them. */
  private closedStarts: number[] = [];
  /** The calls in the closed turns and the turn each is in, to notice a result that lands on one. */
  private closedCalls = new Map<string, number>();
  /** The line the open turn starts at. */
  private openFrom = 0;
  /**
   * While a reconnect replays the history: how many of the lines already
   * read it has sent again. A transcript mostly grows, so a replay is what
   * is held followed by what is new; what is held stays, and a line that
   * differs cuts the conversation there. One the CLI shortened ends before
   * it has sent everything held, which `settle` cuts.
   */
  private replayed: number | null = null;
  /**
   * A replay that starts mid-conversation (a tail, `ChatBatch.before`): its
   * first line is looked for among those held, and the replay checked from
   * there; the held lines before it stay.
   */
  private aligning = false;
  /** A tail whose first line was not among those held: the conversation is drawn from the tail. */
  private restarted = false;

  /** Nothing of the conversation is held yet. */
  get empty(): boolean {
    return this.lines.length === 0;
  }

  /** A replay has not yet sent again every line held. */
  get replaying(): boolean {
    return this.replayed !== null;
  }

  /**
   * A reset: the history again from its first line. With lines to come it
   * is a replay, checked against what is held; with none, the transcript
   * is empty now. Whether that changed the conversation.
   */
  reset(replaying: boolean, tail = false): boolean {
    this.restarted = false;
    if (replaying && this.lines.length > 0) {
      this.replayed = 0;
      this.aligning = tail;
      return false;
    }
    this.replayed = null;
    this.aligning = false;
    this.truncate(0);
    return true;
  }

  /** Whether the last tail started the conversation over, and forgets it. */
  takeRestarted(): boolean {
    const restarted = this.restarted;
    this.restarted = false;
    return restarted;
  }

  /**
   * Lines from before the first one held, an older page: the conversation
   * is read again from its new first line, and a replay under way goes on
   * where it was.
   */
  prepend(lines: readonly TranscriptLine[]): boolean {
    if (lines.length === 0) return false;
    // A copy: the cut empties the array it holds in place.
    const held = [...this.lines];
    const replayed = this.replayed;
    this.truncate(0);
    this.lines = [...lines, ...held];
    this.unread = 0;
    if (replayed !== null) this.replayed = replayed + lines.length;
    return true;
  }

  /** A replay that will send nothing more: what is held stays as it is. */
  endReplay(): void {
    this.replayed = null;
    this.aligning = false;
  }

  /** One line of the conversation; whether it changed what is held. */
  take(raw: string, entry: unknown): boolean {
    if (this.aligning) {
      this.aligning = false;
      const at = this.lastIndexOf(raw);
      if (at < 0) {
        this.replayed = null;
        this.restarted = true;
        this.truncate(0);
      } else {
        this.replayed = at;
      }
    }
    if (this.replayed !== null) {
      if (this.lines[this.replayed]?.raw === raw) {
        this.replayed += 1;
        if (this.replayed === this.lines.length) this.replayed = null;
        return false;
      }
      this.truncate(this.replayed);
      this.replayed = null;
    }
    this.lines.push({ raw, entry });
    return true;
  }

  /**
   * The turns: the closed ones as they were, the rest built from the lines.
   * `whole` says the lines start at the conversation's first, which a task
   * list needs to be drawn (`session-chat-tasks.ts`).
   */
  turns(whole: boolean): ChatTurn[] {
    let answered = Number.POSITIVE_INFINITY;
    for (let index = this.unread; index < this.lines.length; index += 1) {
      answered = Math.min(answered, this.closedAnswered(this.lines[index]?.entry, index));
    }
    this.unread = this.lines.length;
    if (answered < this.closed.length) this.reopen(answered);
    const { turns, starts } = buildTurns(
      this.lines.length,
      (index) => this.lines[index]?.entry,
      this.openFrom,
      false,
      lastModel(this.closed),
      ledgerOf(this.closed, whole),
    );
    const open = turns.length - 1;
    for (const [index, turn] of turns.slice(0, Math.max(0, open)).entries()) {
      const at = this.closed.length;
      this.closed.push(turn);
      this.closedStarts.push(starts[index] ?? this.openFrom);
      for (const step of turn.steps)
        if (step.kind === 'tool') this.closedCalls.set(step.call.id, at);
    }
    if (open > 0) this.openFrom = starts[open] ?? this.openFrom;
    const last = turns[open];
    return last ? [...this.closed, last] : [...this.closed];
  }

  /** What the first lines held say of the agent that started. */
  start(): ChatStart | null {
    return startOf(this.lines);
  }

  /**
   * Ends a replay that went quiet before it sent every line held: the
   * transcript is shorter now, so the lines it did not send again go.
   * Whether any did.
   */
  settle(): boolean {
    this.aligning = false;
    if (this.replayed === null) return false;
    const length = this.replayed;
    this.replayed = null;
    this.truncate(length);
    return true;
  }

  /**
   * Keeps the first `length` lines, and opens again every closed turn that
   * held one past them or took a result from one.
   */
  private truncate(length: number): void {
    let turn = length === 0 ? 0 : Number.POSITIVE_INFINITY;
    // A result past the cut that landed on a closed turn's call goes with it.
    for (let index = length; index < this.lines.length && turn > 0; index += 1) {
      turn = Math.min(turn, this.closedAnswered(this.lines[index]?.entry, index));
    }
    this.lines.length = Math.min(this.lines.length, length);
    this.unread = Math.min(this.unread, length);
    if (length < this.openFrom) {
      // The first closed turn that runs past `length`: it ends where the next starts.
      let first = 0;
      while ((this.closedStarts[first + 1] ?? this.openFrom) <= length) first += 1;
      turn = Math.min(turn, first);
    }
    if (turn >= this.closed.length) return;
    this.reopen(turn);
    if (turn === 0) this.openFrom = 0;
  }

  /** Opens the closed turns from `turn` on again, for the next build to make afresh. */
  private reopen(turn: number): void {
    this.openFrom = this.closedStarts[turn] ?? 0;
    this.closed = this.closed.slice(0, turn);
    this.closedStarts = this.closedStarts.slice(0, turn);
    for (const [call, at] of this.closedCalls) if (at >= turn) this.closedCalls.delete(call);
  }

  /** Where a line is held, looked for from the end, where a tail starts; -1 for nowhere. */
  private lastIndexOf(raw: string): number {
    for (let index = this.lines.length - 1; index >= 0; index -= 1) {
      if (this.lines[index]?.raw === raw) return index;
    }
    return -1;
  }

  /** The earliest closed turn a result in this entry lands on; `Infinity` for none. */
  private closedAnswered(entry: unknown, index: number): number {
    if (this.closedCalls.size === 0) return Number.POSITIVE_INFINITY;
    const reading = classify(entry, index);
    if (reading?.kind !== 'results') return Number.POSITIVE_INFINITY;
    return Math.min(
      ...reading.results.map(
        (result) => this.closedCalls.get(result.toolUseId) ?? Number.POSITIVE_INFINITY,
      ),
    );
  }
}
