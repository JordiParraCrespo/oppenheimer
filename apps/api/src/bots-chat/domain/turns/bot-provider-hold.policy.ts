import type { BotTurnFailure, BotTurnOrigin } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import type { BotTurnEntity } from './bot-turn.entity';

/**
 * A turn nobody asked for does not run into a provider that just refused the
 * bot's account. Web PM's chat filled with "The Anthropic
 * account is out of quota or credit", one card per routine run and wake,
 * each a second long: a goal pauses and a loop stops on that failure, but a
 * routine or a subscription's wake queued the next turn regardless. Once a
 * turn on the provider fails because the account is spent or its key or
 * sign-in was refused, the routines' runs that follow are skipped before
 * they queue a turn (`BotRoutineTarget`), and the wakes' turns end without
 * reaching it (silently, as a turn with nothing to say), until
 * `BOT_PROVIDER_HOLD_MS` has passed; the first after that tries again, and
 * one more failure holds them again. A person's message always runs, and
 * once one gets through the hold is gone.
 */

/** How long a refused account holds the turns nobody asked for. */
export const BOT_PROVIDER_HOLD_MS = Duration.hours(1).toMilliseconds();

/** The failures of the account rather than of the turn: retrying does not help until it is fixed. */
const ACCOUNT_FAILURES: readonly BotTurnFailure[] = ['usage_limit', 'credential'];

/** Whether a failure is the account's (spent, or its key or sign-in refused) rather than the call's. */
export function isAccountFailure(failure: BotTurnFailure | null | undefined): boolean {
  return !!failure && ACCOUNT_FAILURES.includes(failure);
}

/**
 * Whether the same request asked again only pays for the same refusal: the
 * provider refused it for itself (past the model's context, its content, a
 * model it no longer has) or for the account.
 */
export function isFinalRefusal(failure: BotTurnFailure | null | undefined): boolean {
  return failure === 'context' || failure === 'refused' || isAccountFailure(failure);
}

/**
 * The turns that run with nobody waiting and nothing else to stop them (a
 * routine's run, a wake, a look the bot asked for): a
 * goal pauses and a loop stops on the failure on their own, and a bot's ask
 * is answered by its turn's end, so they keep their own rules.
 */
const HELD_ORIGINS: readonly BotTurnOrigin[] = ['routine', 'subscription', 'check_back'];

/** Whether a turn of this origin can be held at all: the read of the last turn is spent only then. */
export function holdableOrigin(origin: BotTurnOrigin): boolean {
  return HELD_ORIGINS.includes(origin);
}

/** The bot's last turn on the provider that reached it or failed, as the hold reads it. */
export type LastProviderTurn = Pick<BotTurnEntity, 'status' | 'failure' | 'endedAt'>;

/**
 * Whether the turn ends without running, held by the provider's refusal of the
 * account. A refusal for credit holds nothing while the provider has another
 * key not marked spent that this server can open (`keyLeft`): the next turn runs on it.
 */
export function heldByProvider(
  turn: Pick<BotTurnEntity, 'origin'>,
  last: LastProviderTurn | null,
  now: Date,
  keyLeft = false,
): boolean {
  if (!holdableOrigin(turn.origin)) return false;
  if (!last || last.status !== 'failed' || !last.endedAt) return false;
  if (!isAccountFailure(last.failure)) return false;
  if (last.failure === 'usage_limit' && keyLeft) return false;
  return (
    Time.fromDate(now)
      .since(Time.fromDate(last.endedAt))
      .compareTo(Duration.milliseconds(BOT_PROVIDER_HOLD_MS)) < 0
  );
}
