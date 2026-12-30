/**
 * A message typed into the agent's prompt that its transcript has not shown
 * yet: the agent writes the prompt down only once it takes it, and the host
 * sends the line on after, so the chat draws it until then.
 */
export interface ChatSending {
  id: string;
  text: string;
  /** How many files went with it, already pasted into the prompt; 0 for words alone. */
  files: number;
  /** The images among them, to draw until the transcript's own previews arrive. */
  images: readonly File[];
}

/** What the matching reads of a turn: its id, and the prompt that opened it. */
interface PromptedTurn {
  id: string;
  prompt: { id: string; text: string } | null;
}

/** A turn as `SentMessages` reads it: also how far it has run. */
interface RunningTurn extends PromptedTurn {
  steps: readonly unknown[];
}

/**
 * How long a sent message is drawn, once the agent is free, while its
 * prompt has not come back in the transcript: one the agent never writes
 * down (a keystroke its picker took, a command it answers out of the
 * transcript) must not stay forever. While the agent works the wait does
 * not run: a message can wait the whole turn for it.
 */
const SENDING_FOR_MS = 30_000;

/**
 * Which sent messages a conversation's prompts have replaced. Each message
 * looks only at the turns after the one that was last when it went (`after`),
 * for a prompt that says its words, however the transcript spaces them; one
 * with no words (files alone, their paths pasted into the prompt) has none
 * to look for, and takes the first prompt after it. The oldest message takes
 * the first such prompt, and a prompt in `matched`, or taken earlier in this
 * call, takes none. Pure: the caller keeps what was taken.
 */
export function matchSent<Sent extends Pick<ChatSending, 'id' | 'text'>>(
  sending: readonly Sent[],
  after: (id: string) => string | null,
  turns: readonly PromptedTurn[],
  matched: ReadonlySet<string>,
): { left: Sent[]; taken: Map<string, string> } {
  const taken = new Map<string, string>();
  const used = (prompt: string) => matched.has(prompt) || [...taken.values()].includes(prompt);
  const left = sending.filter((held) => {
    const anchor = after(held.id);
    const start = anchor ? turns.findIndex((turn) => turn.id === anchor) + 1 : 0;
    const words = unspaced(held.text);
    const says = (text: string) => words === '' || unspaced(text).includes(words);
    const prompt = turns
      .slice(start)
      .find(
        (turn) => turn.prompt !== null && !used(turn.prompt.id) && says(turn.prompt.text),
      )?.prompt;
    if (!prompt) return true;
    taken.set(held.id, prompt.id);
    return false;
  });
  return { left, taken };
}

/**
 * The messages on their way, for `SessionChat`: when each went and the timer
 * that lets it go, and the prompts that have replaced one, held while any
 * other is still on its way so a later batch never hands one of them to a
 * second message that says the same.
 */
export class SentMessages {
  private readonly anchors = new Map<
    string,
    {
      after: string | null;
      /** Sent into the turn `after` while it ran: how many steps it had then. */
      into: number | null;
      /** The wait, while the agent is free (`pace`). */
      timer: ReturnType<typeof setTimeout> | null;
    }
  >();
  private readonly matched = new Set<string>();
  private ids = 0;

  /** `expire` lets go of a message whose prompt has not come in `SENDING_FOR_MS`. */
  constructor(private readonly expire: (id: string) => void) {}

  /**
   * A message just typed, after the turn `after` (none when the chat has no
   * turn yet). `into` is the step count of that turn when it is still
   * running: the agent takes such a message at its next call, into that
   * turn. Claude Code's comes back as a prompt; for one that does not, the
   * turn's next step lets it go. Its wait starts at the next `pace`.
   */
  start(
    text: string,
    after: string | null,
    {
      files = 0,
      images = [],
      into = null,
    }: { files?: number; images?: readonly File[]; into?: number | null } = {},
  ): ChatSending {
    this.ids += 1;
    const id = `sending-${this.ids}`;
    this.anchors.set(id, { after, into, timer: null });
    return { id, text, files, images };
  }

  /** Holds every wait while the agent works, and starts them again from nothing once it is free. */
  pace(working: boolean): void {
    for (const [id, anchor] of this.anchors) {
      if (working) {
        if (anchor.timer) clearTimeout(anchor.timer);
        anchor.timer = null;
      } else if (!anchor.timer) {
        anchor.timer = setTimeout(() => {
          if (this.anchors.delete(id)) this.expire(id);
        }, SENDING_FOR_MS);
      }
    }
  }

  /** What of `sending` is still on its way once `turns` are in; the same array when none landed. */
  landed(sending: readonly ChatSending[], turns: readonly RunningTurn[]): readonly ChatSending[] {
    if (sending.length === 0) {
      this.matched.clear();
      return sending;
    }
    const matching = matchSent(
      sending,
      (id) => this.anchors.get(id)?.after ?? null,
      turns,
      this.matched,
    );
    const left = matching.left.filter((held) => !this.takenInto(held.id, turns));
    for (const held of sending) {
      if (left.includes(held)) continue;
      const timer = this.anchors.get(held.id)?.timer;
      if (timer) clearTimeout(timer);
      this.anchors.delete(held.id);
    }
    for (const prompt of matching.taken.values()) this.matched.add(prompt);
    if (left.length === 0) this.matched.clear();
    return left.length === sending.length ? sending : left;
  }

  /** A message sent into a running turn that the turn has gone on past, or that opened a turn after it. */
  private takenInto(id: string, turns: readonly RunningTurn[]): boolean {
    const anchor = this.anchors.get(id);
    if (anchor?.into == null) return false;
    const at = turns.findIndex((turn) => turn.id === anchor.after);
    const turn = turns[at];
    if (!turn) return false;
    return turn.steps.length > anchor.into || at < turns.length - 1;
  }

  /** Lets one message go, its timer with it: it never reached the agent. */
  forget(id: string): void {
    const timer = this.anchors.get(id)?.timer;
    if (timer) clearTimeout(timer);
    this.anchors.delete(id);
  }

  /** Lets every message go, its timer with it: the pane that sent them is gone. */
  drop(): void {
    for (const { timer } of this.anchors.values()) if (timer) clearTimeout(timer);
    this.anchors.clear();
    this.matched.clear();
  }
}

/**
 * A message's words with no spacing, to know it in its prompt: the
 * transcript writes some the way the CLI read them, not as typed (`!ls`
 * comes back as `! ls`, a command's arguments with one space).
 */
function unspaced(text: string): string {
  return text.replace(/\s+/g, '');
}
