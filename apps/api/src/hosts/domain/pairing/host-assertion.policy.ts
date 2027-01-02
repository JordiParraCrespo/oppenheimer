import { Duration, Time } from '@oppenheimer/shared/time';

/**
 * The longest a boot assertion may live. The runner mints one per dial with a
 * five-minute expiry (`BootTokenTTL`), so anything claiming more than that was
 * not minted by a runner this control plane knows how to talk to.
 *
 * The lifetime is left where the runner put it rather than shortened, because
 * the replay guard is what refuses a captured token — a shorter window
 * would only fail a slow dial from a phone tethering a laptop.
 */
const MAX_LIFETIME_SECONDS = Duration.minutes(5).toSeconds();

/** How far a host's clock may be from ours. */
const CLOCK_SKEW_SECONDS = 30;

const secondsBetween = (from: Date, to: Date) =>
  Time.fromDate(to).since(Time.fromDate(from)).toSeconds();

/** Why an assertion's times refuse it, in words for an operator's log; null when they hold. */
export function assertionLifetimeRefusal({
  issuedAt,
  expiresAt,
  now,
}: {
  issuedAt: Date;
  expiresAt: Date;
  now: Date;
}): string | null {
  const secondsLeft = secondsBetween(now, expiresAt);
  if (secondsLeft <= -CLOCK_SKEW_SECONDS) return 'expired';
  if (secondsLeft > MAX_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS) {
    return 'lives longer than a boot token';
  }
  // **Claimed life, not remaining life.** A token issued last week with four
  // minutes left on it was not minted as a boot token, and capping only what
  // is left would accept it. Both bounds matter: this one is what the token
  // says about itself, the one above is what the replay window is sized
  // against. That one goes first, so the span measured here is one a
  // `Duration` can hold.
  if (secondsBetween(issuedAt, expiresAt) > MAX_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS) {
    return 'minted with a longer life than a boot token';
  }
  // A future `iat` is either a clock that is wrong by more than the skew we
  // tolerate, or a token minted to outlive this check.
  if (secondsBetween(now, issuedAt) > CLOCK_SKEW_SECONDS) return 'issued in the future';
  return null;
}

/** How long a used assertion's id is remembered: as long as the assertion could still be accepted. */
export function replayWindowSeconds(expiresAt: Date, now: Date): number {
  return Math.max(1, Math.ceil(secondsBetween(now, expiresAt)) + CLOCK_SKEW_SECONDS);
}
