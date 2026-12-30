import type { SessionAgent } from '../session.entity';

/**
 * How fast the model wrote in a turn, kept apart from the turn loop that
 * reads the transcript: the output tokens of each answer over the time from
 * what the agent was handed (the prompt, a tool's result) to the answer's
 * last line, so time spent running tools is left out.
 */

/** The agents whose transcript lines are stamped when they were written, so their speed holds. */
const TIMED_AGENTS: ReadonlySet<SessionAgent> = new Set<SessionAgent>(['claude-code']);

/**
 * Whether a turn's speed can be shown for an agent. OpenCode stamps a line
 * when its part started, which leaves the writing out and reads many times
 * too fast; the other agents send no output counts.
 */
export function writingIsTimed(agent: SessionAgent | null): boolean {
  return agent !== null && TIMED_AGENTS.has(agent);
}

interface Writing<T> {
  turn: T;
  from: Date;
  to: Date;
  tokens: number;
}

/**
 * Each answer's writing, by its API message, as the turn loop meets the
 * transcript's lines. Claude Code writes a message as a line per block, its
 * usage as it stood then, so a message counts once, at its largest count.
 */
export class WritingClock<T extends { output?: { tokens: number; ms: number } }> {
  private readonly messages = new Map<string, Writing<T>>();
  /** When the agent was last handed something to answer, or last wrote. */
  private handed: Date | null = null;

  /** Every line in order but the asides (`isAside`), so the next answer knows when its writing started. */
  line(at: Date | null, answer?: { turn: T; message: string; tokens: number | null }): void {
    const since = this.handed;
    if (at) this.handed = at;
    if (!answer) return;
    const written = this.messages.get(answer.message);
    const tokens = answer.tokens ?? 0;
    if (written) {
      if (at) written.to = at;
      written.tokens = Math.max(written.tokens, tokens);
    } else if (since && at) {
      // Kept from its first line, counted or not: a later line's count is the whole message's.
      this.messages.set(answer.message, { turn: answer.turn, from: since, to: at, tokens });
    }
  }

  /** Each turn's tokens and writing time, onto the turns met. */
  settle(): void {
    for (const { turn, from, to, tokens } of this.messages.values()) {
      const ms = to.getTime() - from.getTime();
      if (ms <= 0 || tokens <= 0) continue;
      turn.output = {
        tokens: (turn.output?.tokens ?? 0) + tokens,
        ms: (turn.output?.ms ?? 0) + ms,
      };
    }
  }
}
