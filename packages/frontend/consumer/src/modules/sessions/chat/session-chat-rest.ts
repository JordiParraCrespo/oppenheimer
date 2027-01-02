import { isAside } from './chat-asides';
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
  /** The agent is at its prompt now. */
  atRest = false;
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

/** What is known of how a turn its transcript left open ended, beside its steps. */
export interface TurnEnd {
  /** The person pressed the chat's Stop during it. */
  stopped: boolean;
  /** Why it failed, off the screen of an agent whose transcript does not say. */
  failure: string | null;
  /** How many steps it had (`workedSteps`): one that has more by now went on, and ends as its transcript says. */
  steps: number;
}

/** The steps of the agent's work: a recap, or another aside, is noted on a turn that ended too. */
export function workedSteps(turn: ChatTurn): ChatStep[] {
  return turn.steps.filter((step) => !isAside(step));
}

/**
 * The turns with those the transcript left open ended as their `ends` say:
 * the last one unless the agent is at work on it again (`over`), and any before
 * it, whose end only the screen showed and the next prompt took off it.
 */
export function endLeftTurns(
  turns: ChatTurn[],
  ends: ReadonlyMap<string, TurnEnd>,
  over: boolean,
): ChatTurn[] {
  if (ends.size === 0) return turns;
  return turns.map((turn, index) => {
    const end = ends.get(turn.id);
    const left = index < turns.length - 1 || (over && turn.working);
    return end && left && workedSteps(turn).length === end.steps ? endTurn(turn, end) : turn;
  });
}

/**
 * One turn ended: a call still running got no result, and what ended it is
 * said: why it failed, the person's own Stop (one with no steps too, stopped
 * before the agent had said anything), or a cut, in the middle of a call or a
 * thought, or after a note. One that ends on anything else says nothing: a turn may end with no words.
 */
function endTurn(turn: ChatTurn, { stopped, failure }: TurnEnd): ChatTurn {
  const worked = workedSteps(turn);
  const last = worked.at(-1);
  const cut =
    last?.kind === 'thinking' ||
    (last?.kind === 'reply' && last.note === true) ||
    worked.some((step) => step.kind === 'tool' && step.call.status === 'running');
  const steps = turn.steps.map(
    (step): ChatStep =>
      step.kind === 'tool' && step.call.status === 'running'
        ? { ...step, call: { ...step.call, status: 'failed' } }
        : step,
  );
  const end = { id: `${turn.id}:rest`, at: turn.lastAt };
  if (failure !== null) {
    steps.push({ kind: 'reply', ...end, text: `**Error**: ${failure}`, truncated: false });
  } else if (stopped || worked.length === 0) {
    steps.push({ kind: 'notice', ...end, notice: 'interrupted' });
  } else if (cut) {
    steps.push({ kind: 'notice', ...end, notice: 'cut' });
  }
  return { ...turn, steps, working: false };
}
