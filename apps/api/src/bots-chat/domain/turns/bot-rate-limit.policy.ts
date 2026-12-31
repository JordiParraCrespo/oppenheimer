import { Time } from '@oppenheimer/shared/time';
import { promptText } from '../tools/bot-prompt-text.policy';
/**
 * A system a bot's tool calls (Gmail, GitHub, a calendar) limiting our
 * requests. Running into one is a normal part
 * of working through a mailbox or a repository, not a fault: the call did
 * nothing, the limit passes on its own at a time the system named, and the
 * only wrong move is to call again before then. So a limited call reads to the
 * model as a wait with a time, never as the provider's error text, and the
 * turn that met it carries the time to whatever queues more work after it.
 */

/** A system limiting calls, and when it may be called again. */
export interface BotRateLimit {
  system: string;
  resetAt: Date;
}

/** The key a limited call's data carries its limit under, as JSON. */
export const RATE_LIMIT_DATA_KEY = 'rateLimit';

/** The limit as a call's data stores it. */
export function rateLimitData(limit: BotRateLimit): string {
  return JSON.stringify(rateLimitRecordOf(limit));
}

/** A step's limit as its message's row and the response hold it, the time as ISO; null when it met none. */
export function rateLimitRecordOf(
  limit: BotRateLimit | null | undefined,
): { system: string; resetAt: string } | null {
  return limit ? { system: limit.system, resetAt: limit.resetAt.toISOString() } : null;
}

/** The limit a call's data carried (JSON, as tool data is strings), or null when none or malformed. */
export function rateLimitOfData(value: string | undefined): BotRateLimit | null {
  if (!value) return null;
  try {
    return rateLimitOfRecord(JSON.parse(value));
  } catch {
    return null;
  }
}

/** A limit stored as `{ system, resetAt }` with the time as ISO, or null when it is not one. */
export function rateLimitOfRecord(value: unknown): BotRateLimit | null {
  if (!value || typeof value !== 'object') return null;
  const { system, resetAt } = value as { system?: unknown; resetAt?: unknown };
  if (typeof system !== 'string' || typeof resetAt !== 'string') return null;
  const at = new Date(resetAt);
  return Number.isNaN(at.getTime()) ? null : { system, resetAt: at };
}

/**
 * The limit a turn's end holds its goal's next decision for: the one it
 * ended on, while it has not passed; null when nothing holds it.
 */
export function heldBy(limit: BotRateLimit | null, now: Date): BotRateLimit | null {
  return limit && limit.resetAt > now ? limit : null;
}

/** The later of two limits: a turn that met two waits for both, and names the one it waits on. */
export function laterLimit(held: BotRateLimit | null, limit: BotRateLimit): BotRateLimit {
  return held && held.resetAt >= limit.resetAt ? held : limit;
}

/**
 * What the model reads when a call ended on a limit: who is limiting, until
 * when, that this is expected and passes, and what to do with the rest of the
 * turn. `code` is the integration's catalog code. It does not claim the call
 * changed nothing: a tool that writes in several steps may have made some
 * before the limit, and one that knows reports them as a partial answer
 * instead (`rateLimitedPartwayLine`).
 */
export function rateLimitedLine(code: string, limit: BotRateLimit, now: Date): string {
  return promptText('core/tools-rate-limit.rate-limited-line', {
    code,
    system: limit.system,
    until: untilWords(limit, now),
    waitAdvice: waitAdvice(limit),
  });
}

/**
 * The tail a tool adds when the limit stopped its work partway: what it did
 * stands, the rest was not reached.
 */
export function rateLimitedPartwayLine(limit: BotRateLimit, notReached: number, now: Date): string {
  return promptText('core/tools-rate-limit.rate-limited-partway-line', {
    system: limit.system,
    until: untilWords(limit, now),
    notReached: String(notReached),
    waitAdvice: waitAdvice(limit),
  });
}

function untilWords(limit: BotRateLimit, now: Date): string {
  const seconds = Math.max(
    1,
    Math.ceil(Time.fromDate(limit.resetAt).since(Time.fromDate(now)).toSeconds()),
  );
  const wait = seconds < 120 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`;
  return `until ${limit.resetAt.toISOString()} (in about ${wait})`;
}

function waitAdvice(limit: BotRateLimit): string {
  return promptText('core/tools-rate-limit.wait-advice', { system: limit.system });
}
