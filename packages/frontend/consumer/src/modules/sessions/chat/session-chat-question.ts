import type { ChatAsking } from './agent-screens';

/** How long a question held back may take to open once the prompt is empty: Claude Code's took 0.8 s. */
const OPENS_WITHIN_MS = 2000;
/** How many times the prompt is emptied for it: a long draft takes the keys more than once. */
const TRIES = 3;
/** After the screen says it is open, for the same reading to say what it asks (`setPermission`). */
const READ_MS = 50;

/** What a held-back question is opened through. */
interface Prompt {
  asking: () => ChatAsking | null;
  /** Something is on its way into the prompt, which emptying it would lose: a message, or files. */
  busy: () => boolean;
  /** Types the keys that empty it. */
  empty: () => void;
  /** An answer waits now, or no longer does. */
  onWaiting: (waiting: boolean) => void;
}

/**
 * Why an answer, or a Stop, did not go through: the question stayed closed, or
 * it (or the terminal, or the turn to stop) went first. `lost`: the agent still
 * asks, and was not seen to take all that was typed, or its review did not say
 * the answer, or its picker was begun already or
 * never seen. `cramped`: its screen has no room to show the answer whole, so it
 * was not begun. `silent`, of a Stop or a Dismiss alone: the agent's screen says
 * nothing new, as behind a link that is down.
 */
export type AnswerDropped = 'closed' | 'gone' | 'lost' | 'cramped' | 'silent';

/** An answer to a question on the screen: its keys, and what it needs to know. */
export interface QuestionAnswer {
  type: () => void;
  /** Whether it is still the question that was answered. */
  stands: () => boolean;
  /** It did not go through after all. */
  onDropped?: (why: AnswerDropped) => void;
}

/**
 * The answer that waits for a question the agent holds back until its prompt
 * is empty (`ChatAsking`): its keys would go into the draft there. The prompt
 * is emptied and the answer typed once the question is open. One at a time,
 * so two presses never both land on it.
 */
export class HeldQuestion {
  private answer: QuestionAnswer | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;

  constructor(private readonly prompt: Prompt) {}

  get waiting(): boolean {
    return this.answer !== null;
  }

  /** Opens the question and types the answer. False while another answer waits. */
  open(answer: QuestionAnswer): boolean {
    if (this.answer) return false;
    this.answer = answer;
    this.tries = 0;
    this.prompt.onWaiting(true);
    this.step();
    return true;
  }

  /** The screen was read again. */
  read(): void {
    if (!this.answer) return;
    const asking = this.prompt.asking();
    if (asking === 'open') this.next(() => this.settle(), READ_MS);
    // The notice left, and the question is drawn after it: later on a slow connection.
    if (asking === null) this.next(() => this.step(), OPENS_WITHIN_MS);
  }

  /** Lets go of the answer that waits, untyped. */
  drop(why: AnswerDropped = 'gone'): void {
    const answer = this.take();
    answer?.onDropped?.(why);
  }

  private take(): QuestionAnswer | null {
    const { answer } = this;
    this.answer = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (answer) this.prompt.onWaiting(false);
    return answer;
  }

  private step(): void {
    const held = this.prompt.asking() === 'held';
    if (!this.prompt.busy()) {
      // Neither held nor open for this long, it went away.
      if (!held || this.tries === TRIES) {
        this.drop(held ? 'closed' : 'gone');
        return;
      }
      this.tries += 1;
      this.prompt.empty();
    }
    this.next(() => this.step(), OPENS_WITHIN_MS);
  }

  private next(then: () => void, afterMs: number): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(then, afterMs);
  }

  private settle(): void {
    const { answer } = this;
    const asking = this.prompt.asking();
    if (!answer || asking !== 'open' || !answer.stands()) {
      this.drop(asking === 'held' ? 'closed' : 'gone');
      return;
    }
    this.take();
    answer.type();
  }
}
