import type { BotId, UserId } from '@oppenheimer/shared';
import { bracketedOf, clearOf } from '@oppenheimer/shared/agents';
import { Duration, Time } from '@oppenheimer/shared/time';
import type { SessionFold } from '../session-state.policy';
import type { SessionTurnFold } from '../transcript/session-turn.policy';

/**
 * A follow-up prompt typed into a running session's agent by somebody other
 * than a person at its terminal: whether the agent can take one
 * now, and the keys that give it the words the way the console's chat view
 * does.
 */

/**
 * Who sent a prompt, as the API read it when it typed it: the bot whose turn
 * made the call and the turn itself; a wake the session's own agent asked
 * for: what woke it and the wake's
 * id; or the person whose credential called `POST /sessions/{id}/prompt` (the
 * `opp` CLI, an MCP client, a script). Recorded on the `prompt.sent` entry, so
 * the log says who spoke whatever the words claim.
 */
export type SessionPromptSender =
  | { kind: 'bot'; botId: BotId; turnId: string }
  | { kind: 'wake'; source: SessionWakeSource; wakeId: string }
  | { kind: 'person'; userId: UserId };

/** What a wake comes from: a pull request the agent watches, or a time it set. */
export const SESSION_WAKE_SOURCES = ['github', 'schedule'] as const;
export type SessionWakeSource = (typeof SESSION_WAKE_SOURCES)[number];

/** Several lines go to the agent as one bracketed paste, so a newline in them is not Enter. */
const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const ENTER = '\r';

/** How long the agent's prompt takes the text before Enter submits it (the chat view's wait). */
export const PROMPT_SUBMIT_GAP_MS = 60;

/**
 * How long a prompt already sent holds off the next one while the agent has
 * not been seen taking it. A prompt an agent takes without a report (a slash
 * command it answers at once) must not hold the session for ever.
 */
export const PROMPT_SETTLE_SECONDS = 60;

/**
 * Why the agent cannot take a prompt now, or null when it can. Only an open
 * session whose agent was last seen at its prompt (or never reported, as an
 * agent with no screen manifest does) takes one: a starting agent may not be
 * up, a working one would read it mid-task, and a blocked one would take the
 * words as the answer to its question or dialog.
 *
 * A prompt sent moments ago moves neither the state nor what the agent was
 * seen doing, so the turn it opened is the claim: while that follow-up is
 * still queued and the session has been quiet for less than
 * {@link PROMPT_SETTLE_SECONDS}, the next prompt waits, so two sent at once
 * never type into one another. `now` is a parameter so the function stays pure.
 */
export function promptRefusal(
  fold: Pick<SessionFold, 'state' | 'lastObservedState' | 'lastEventAt'>,
  latestTurn: Pick<SessionTurnFold, 'origin' | 'state'> | null,
  now: Date,
): string | null {
  if (fold.state !== 'open') return `The session is ${fold.state}, not running.`;
  if (fold.lastObservedState === 'working') {
    return 'The agent is working on a task; wait for it to finish.';
  }
  if (fold.lastObservedState === 'blocked') {
    return 'The agent is waiting on a question or a permission dialog; answer that first.';
  }
  const quietFor = fold.lastEventAt
    ? Time.fromDate(now).since(Time.fromDate(fold.lastEventAt)).toSeconds()
    : 0;
  if (
    latestTurn?.origin === 'follow_up' &&
    latestTurn.state === 'queued' &&
    quietFor < PROMPT_SETTLE_SECONDS
  ) {
    return 'Another prompt was just sent and the agent has not taken it yet; wait for it.';
  }
  return null;
}

/**
 * {@link promptRefusal} for an agent in a terminal, which a stop ends while the
 * session stays `open`: keys typed then reach nobody. A vendor's agent takes a
 * new run after a stop, so its rule does not ask this.
 */
export function terminalPromptRefusal(
  fold: Pick<SessionFold, 'state' | 'stoppedAt' | 'lastObservedState' | 'lastEventAt'>,
  latestTurn: Pick<SessionTurnFold, 'origin' | 'state'> | null,
  now: Date,
): string | null {
  if (fold.stoppedAt !== null) return 'The session is stopped, not running.';
  return promptRefusal(fold, latestTurn, now);
}

/**
 * Why a cloud session's agent at its vendor cannot take a next instruction
 * now, or null when it can. A vendor takes one as a new run only while none runs,
 * so a run still going is a wait; past that, {@link promptRefusal}, which a
 * terminal shares: an open session whose agent is not working, with no prompt
 * still waiting to be taken. A terminal's refusal of a stopped session is not
 * asked, since a new run starts the agent again.
 */
export function cloudPromptRefusal(
  run: { isActive: boolean },
  fold: Pick<SessionFold, 'state' | 'lastObservedState' | 'lastEventAt'>,
  latestTurn: Pick<SessionTurnFold, 'origin' | 'state'> | null,
  now: Date,
): string | null {
  if (run.isActive) return 'The cloud agent is still on its last run; wait for it to finish.';
  // A follow-up still queued is one the vendor never confirmed (a confirmed
  // one moves its turn on): it may be running there unseen, so another is
  // held off longer than a terminal's, and never sent blind on a retry.
  const quietFor = fold.lastEventAt
    ? Time.fromDate(now).since(Time.fromDate(fold.lastEventAt)).toSeconds()
    : 0;
  if (
    latestTurn?.origin === 'follow_up' &&
    latestTurn.state === 'queued' &&
    quietFor < CLOUD_UNCONFIRMED_HOLD_SECONDS
  ) {
    return 'An earlier follow-up was not confirmed by the vendor and may be running there; check the session at its vendor before sending another.';
  }
  return promptRefusal(fold, latestTurn, now);
}

/**
 * How long a follow-up the vendor never confirmed holds off the next one:
 * long enough for a person to look at the vendor's page, short enough that
 * a lost one does not hold the session for good.
 */
export const CLOUD_UNCONFIRMED_HOLD_SECONDS = Duration.minutes(15).toSeconds();

/**
 * How a message is typed into `agent`: the words, then Enter, each one write,
 * the keys the chat view types, with the gap between writes. Several lines go
 * as one paste, and so does one line to an agent that takes an Enter right
 * after typed keys for a pasted newline (agy's, `bracketedOf`); a paste's end
 * in the words is dropped, so the paste ends where they do. An agent whose
 * prompt can hold text nobody left there (ZCode's, which recalls its last
 * prompt on an Up arrow, or Claude Code's, which takes back a message it was
 * stopped on) is sent its clear keys first, and the writes are
 * spaced by the time it takes to act on them (`clearOf`).
 */
export function promptTyping(text: string, agent: string): { keys: string[]; gapMs: number } {
  const words =
    bracketedOf(agent) || text.includes('\n')
      ? `${PASTE_START}${text.replaceAll(PASTE_END, '')}${PASTE_END}`
      : text;
  const clear = clearOf(agent);
  if (!clear) return { keys: [words, ENTER], gapMs: PROMPT_SUBMIT_GAP_MS };
  return {
    keys: [clear.keys, words, ENTER],
    gapMs: Math.max(PROMPT_SUBMIT_GAP_MS, clear.settleMs),
  };
}
