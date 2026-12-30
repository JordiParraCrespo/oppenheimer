import type { ChatStep, ChatTurn } from './session-chat-types';

/**
 * How long the agent has to sit at its prompt before a turn its transcript
 * left open is over: past the moment between a prompt's line and the first
 * frame of the agent's spinner, and the last lines of a turn on a slow link.
 */
const REST_ENDS_TURN_MS = 2000;

/**
 * Whether the agent has been at its prompt long enough for an open turn to be
 * over. Claude Code writes nothing when it is stopped before its first word
 * (it takes the message back into its prompt), nor when it is killed in the
 * middle of a turn, so only its screen says so.
 */
export class AgentRest {
  private atRest = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The agent has rested long enough: a turn still open is over. */
  over = false;

  constructor(private readonly changed: () => void) {}

  set(atRest: boolean): void {
    if (this.atRest === atRest) return;
    this.atRest = atRest;
    this.wait();
  }

  /** Starts the wait over: the screen moved, or the conversation did, and may be a turn just begun. */
  wait(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const was = this.over;
    this.over = false;
    if (this.atRest) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.over = true;
        this.changed();
      }, REST_ENDS_TURN_MS);
    } else if (was) this.changed();
  }
}

/** What is known of how an open turn ended, beside its steps. */
export interface TurnEnd {
  /** The person pressed the chat's Stop during it. */
  stopped: boolean;
  /** Why it failed, off the screen of an agent whose transcript does not say. */
  failure: string | null;
}

/**
 * The turns with an open last one ended: a call still running got no result,
 * and what ended it is said: why it failed, the person's own Stop (one with
 * no steps too, stopped before the agent had said anything), or a cut.
 */
export function endOpenTurn(turns: ChatTurn[], { stopped, failure }: TurnEnd): ChatTurn[] {
  const last = turns.at(-1);
  if (!last?.working) return turns;
  const steps = last.steps.map(
    (step): ChatStep =>
      step.kind === 'tool' && step.call.status === 'running'
        ? { ...step, call: { ...step.call, status: 'failed' } }
        : step,
  );
  const end = { id: `${last.id}:rest`, at: last.lastAt };
  if (failure !== null) {
    steps.push({ kind: 'reply', ...end, text: `**Error**: ${failure}`, truncated: false });
  } else {
    const notice = stopped || steps.length === 0 ? 'interrupted' : 'cut';
    steps.push({ kind: 'notice', ...end, notice });
  }
  return [...turns.slice(0, -1), { ...last, steps, working: false }];
}
