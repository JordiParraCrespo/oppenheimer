/**
 * How long a message that went waits for its turn to show before the next may
 * go: a message that opens no turn (a command that leaves no prompt, such as
 * Codex's `/compact`) must not hold the rest of the queue.
 */
const QUEUE_SETTLE_MS = 5000;

/** A message that waits: for the agent's turn to end, for the agent to be up, for an answer, or for one just sent. */
export interface ChatQueued {
  id: string;
  text: string;
}

/** The conversation a queue sends into. */
interface Conversation {
  turns: () => readonly { id: string }[];
  queued: () => readonly ChatQueued[];
  publish: (queued: readonly ChatQueued[]) => void;
  /** The agent takes a message now. */
  free: () => boolean;
  send: (text: string) => void;
}

/**
 * The messages that wait until the agent is free, and when each may go: one at
 * a time, never on the heels of another, whose Enter could be what answers the
 * first permission of that one's turn.
 */
export class MessageQueue {
  /** The last message sent between turns: how many there were, and when. */
  private sentLast: { turns: number; at: number } | null = null;
  /**
   * The turn the queue was started during. Nothing goes until it is in the
   * chat again and has ended: a reconnect replays the history in several
   * batches, and one that ends on an older, settled turn is not the agent
   * being free.
   */
  private during: string | null = null;
  /**
   * The messages (their ids) that do not go by themselves: an upload that
   * failed after they were written left files in the prompt, for a later one to take.
   */
  private behindFiles: ReadonlySet<string> = new Set();
  private ids = 0;

  constructor(private readonly chat: Conversation) {}

  /** A message went a moment ago, and its turn has not opened yet. */
  get opening(): boolean {
    const last = this.sentLast;
    return (
      last !== null &&
      this.chat.turns().length <= last.turns &&
      Date.now() - last.at < QUEUE_SETTLE_MS
    );
  }

  /** Notes that a message goes, whose turn is to open before the next one does (or `QUEUE_SETTLE_MS`). */
  goes(): void {
    this.sentLast = { turns: this.chat.turns().length, at: Date.now() };
    setTimeout(() => this.flush(), QUEUE_SETTLE_MS);
  }

  /** Adds one, last, or `first` for words that belong with an answer just given. */
  add(text: string, { first = false }: { first?: boolean } = {}): void {
    this.ids += 1;
    const queued = this.chat.queued();
    if (queued.length === 0) this.during = this.chat.turns().at(-1)?.id ?? null;
    const added = { id: `queued-${this.ids}`, text };
    this.chat.publish(first ? [added, ...queued] : [...queued, added]);
  }

  /** Takes one back; its text, if it was there. */
  take(id: string): string | null {
    const queued = this.chat.queued();
    const taken = queued.find((waiting) => waiting.id === id);
    if (!taken) return null;
    this.chat.publish(queued.filter((waiting) => waiting !== taken));
    return taken.text;
  }

  /** Sends the first that may go, once the agent is free. */
  flush(): void {
    const next = this.chat.queued().find((waiting) => !this.behindFiles.has(waiting.id));
    if (!next || !this.chat.free()) return;
    if (this.during && !this.chat.turns().some((turn) => turn.id === this.during)) return;
    this.during = null;
    if (this.opening) return;
    this.goes();
    this.take(next.id);
    this.chat.send(next.text);
  }

  /** An upload left files in the prompt, which only a message written from now on takes. */
  filesLeft(): void {
    this.behindFiles = new Set(this.chat.queued().map(({ id }) => id));
  }

  /** The prompt holds no files of an earlier upload any more. */
  filesGone(): void {
    this.behindFiles = new Set();
  }

  /** The pane that read the chat is gone: a later one starts afresh. */
  detach(): void {
    this.during = null;
    this.sentLast = null;
  }
}
