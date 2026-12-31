import { BOT_STEP_OUTCOMES, type BotStepOutcomeKind } from '@oppenheimer/shared/schemas/bot';
import { firstLine, startOf } from '../tools/bot-tool-text.policy';
import { type BotStepCause, causeOfRecord, causeWords } from './bot-step-cause.policy';

/**
 * What became of a call that did not do what its name says, or may not have: put on a card instead of run,
 * turned away by the tool itself (a limit, a missing key, an input it cannot
 * use), refused by a host or never answered by it, ended with an exit code, or
 * left without what it went for (a page, an image, a forecast), or ended with
 * an error this API has a code for. A tool that
 * does not say has none. The model reads the answer's own words; the chat
 * draws the step by this, and never by reading those words.
 */
export interface BotStepOutcome {
  kind: BotStepOutcomeKind;
  /** Why it failed, on one line for the person ("Exit code 1"); null when it was asked for. */
  reason: string | null;
  /** The same as a code, for a client to say in its own language; absent when only the words say it: a system's own, a tool's refusal, an error with more to say than its code. */
  cause?: BotStepCause;
}

/** The key a call's data carries its outcome under, as JSON. */
export const STEP_OUTCOME_DATA_KEY = 'stepOutcome';

const REASON_MAX = 300;

/** A call that is on a card and has not run. */
export const ASKED: BotStepOutcome = { kind: 'asked', reason: null };

/**
 * A call that did not do its work, or may not have, and why: a cause, or a
 * system's own words (a provider's error), kept as their first line.
 */
export function failedBecause(why: BotStepCause | string): BotStepOutcome {
  const line = (words: string) => startOf(firstLine(words), REASON_MAX);
  return typeof why === 'string'
    ? { kind: 'failed', reason: line(why) }
    : { kind: 'failed', reason: line(causeWords(why)), cause: why };
}

/** A call that ended with an error of ours: the first line of its answer, and the same as a code. */
export function erredBecause(answer: string, cause: BotStepCause): BotStepOutcome {
  return { ...failedBecause(answer), cause };
}

/** An outcome as it is stored, or null when it is not one. */
export function stepOutcomeOfRecord(value: unknown): BotStepOutcome | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, reason, cause } = value as { kind?: unknown; reason?: unknown; cause?: unknown };
  const known = BOT_STEP_OUTCOMES.find((each) => each === kind);
  if (!known) return null;
  const code = causeOfRecord(cause);
  return {
    kind: known,
    reason: typeof reason === 'string' ? reason : null,
    ...(code && { cause: code }),
  };
}

/** The outcome a call's data carried (JSON, as tool data is strings), or null when none or malformed. */
export function stepOutcomeOfData(value: string | undefined): BotStepOutcome | null {
  if (!value) return null;
  try {
    return stepOutcomeOfRecord(JSON.parse(value));
  } catch {
    return null;
  }
}
