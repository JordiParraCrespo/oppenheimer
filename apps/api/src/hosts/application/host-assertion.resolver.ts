import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '@oppenheimer/backend-cache';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import type { CredentialOwnerPort } from '../../auth/application/credential-owner.port';
import { CREDENTIAL_OWNER } from '../../auth/auth.di-tokens';
import type { HostRepositoryPort } from '../database/host.repository.port';
import { HOST_REPOSITORY, LEGACY_REPLAY_MARKER } from '../hosts.di-tokens';
import {
  assertionIsSignedBy,
  type DecodedHostAssertion,
  decodeHostAssertion,
  looksLikeHostAssertion,
} from '../infrastructure/host-assertion.util';
import type { LegacyReplayMarkerPort } from '../infrastructure/legacy-replay-marker.port';
import type { HostAssertionPort, HostPrincipalIdentity } from './host-assertion.port';
import { HostAssertionRejectedError } from './host-errors.factory';

/**
 * The longest a boot assertion may live. The runner mints one per dial with a
 * five-minute expiry (`BootTokenTTL`), so anything claiming more than that was
 * not minted by a runner this control plane knows how to talk to.
 *
 * The lifetime is left where the runner put it rather than shortened, because
 * the replay guard below is what refuses a captured token — a shorter window
 * would only fail a slow dial from a phone tethering a laptop.
 */
const MAX_LIFETIME_SECONDS = Duration.minutes(5).toSeconds();

const CLOCK_SKEW_SECONDS = 30;

/** Namespace of the burned-`jti` markers in Redis. */
const REPLAY_KEY_PREFIX = 'host-assertion:jti';

/**
 * Four things about the token must hold, and any failure produces one answer:
 *
 * 1. a compact EdDSA JWS, signed by the key its host registered, whose `iss` and
 *    `sub` are the same host id (the runner issues its own credential; anything
 *    else is a different scheme);
 * 2. the audience is this control plane, so another deployment's assertion cannot
 *    be replayed here;
 * 3. not expired, not issued in the future, and minted with no more life than a
 *    boot token has (the claimed lifetime, not just what is left of it);
 * 4. its `jti` has not been seen before.
 *
 * The fourth makes this impure. Only the installation token on `credentials.grant` is
 * sealed to the host's key; a captured assertion could still open a link as that host
 * and inject events into a session's log, the source of truth. One atomic
 * set-if-absent, with the token's remaining lifetime as TTL, closes that.
 */
@Injectable()
export class HostAssertionResolver implements HostAssertionPort {
  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
    private readonly cache: CacheService,
    private readonly configService: ConfigService,
    @Inject(CREDENTIAL_OWNER)
    private readonly owners: CredentialOwnerPort,
    @Inject(LEGACY_REPLAY_MARKER)
    private readonly legacyMarkers: LegacyReplayMarkerPort,
  ) {}

  recognises(bearer: string): boolean {
    return looksLikeHostAssertion(bearer);
  }

  async verify(assertion: string): Promise<HostPrincipalIdentity> {
    const decoded = decodeHostAssertion(assertion);
    if (!decoded) throw this.rejected('not a compact EdDSA assertion');

    const now = new Date();
    const hostId = this.subjectOf(decoded);
    const jti = stringClaim(decoded.claims.jti);
    if (!jti) throw this.rejected('no token id to burn');

    const expiresAt = this.expiryOf(decoded, now);
    if (!this.audienceMatches(decoded)) throw this.rejected('a different control plane');

    const found = await this.hosts.findOneByIdForMachine(hostId);
    if (found.isNone()) throw this.rejected('no such host');

    const host = found.unwrap();
    // One key until the link can carry a rotation.
    if (!assertionIsSignedBy(decoded, [host.publicKey])) {
      throw this.rejected('not signed by this host');
    }
    // The owner's standing is read per dial, never cached, so lifting a ban
    // lets the runner's next dial through.
    if (!(await this.owners.findActiveOwner(host.ownerUserId))) {
      throw this.rejected('the owner may not act');
    }

    await this.burn(hostId, jti, expiresAt, now);

    return { hostId, expiresAt, unpaired: host.isUnpaired };
  }

  /**
   * `iss` and `sub` must agree: the runner is both the issuer and the subject of
   * its own credential, and a token where they differ is describing some other
   * relationship than "this host is calling".
   */
  private subjectOf(decoded: DecodedHostAssertion): string {
    const subject = stringClaim(decoded.claims.sub);
    const issuer = stringClaim(decoded.claims.iss);
    if (!subject || subject !== issuer) throw this.rejected('issuer and subject disagree');
    return subject;
  }

  private expiryOf(decoded: DecodedHostAssertion, now: Date): Date {
    const expiresAt = instantClaim(decoded.claims.exp);
    const issuedAt = instantClaim(decoded.claims.iat);
    if (expiresAt === null) throw this.rejected('no expiry');
    if (issuedAt === null) throw this.rejected('no issued-at');

    const secondsLeft = Time.fromDate(expiresAt).since(Time.fromDate(now)).toSeconds();
    if (secondsLeft <= -CLOCK_SKEW_SECONDS) throw this.rejected('expired');
    if (secondsLeft > MAX_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS) {
      throw this.rejected('lives longer than a boot token');
    }

    // **Claimed life, not remaining life.** A token issued last week with four
    // minutes left on it was not minted as a boot token, and capping only what
    // is left would accept it. Both bounds matter: this one is what the token
    // says about itself, the one above is what the replay window is sized
    // against. That one goes first, so the span measured here is one a
    // `Duration` can hold.
    const claimedLifetime = Time.fromDate(expiresAt).since(Time.fromDate(issuedAt)).toSeconds();
    if (claimedLifetime > MAX_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS) {
      throw this.rejected('minted with a longer life than a boot token');
    }
    // A future `iat` is either a clock that is wrong by more than the skew we
    // tolerate, or a token minted to outlive this check.
    if (
      Time.fromDate(issuedAt)
        .since(Time.fromDate(now))
        .compareTo(Duration.seconds(CLOCK_SKEW_SECONDS)) > 0
    ) {
      throw this.rejected('issued in the future');
    }
    return expiresAt;
  }

  /**
   * The audience is compared against the configured control-plane URL with
   * trailing slashes ignored, because the runner stores whatever URL it was
   * registered with and `https://api.example.com/` is the same deployment as
   * `https://api.example.com`.
   */
  private audienceMatches(decoded: DecodedHostAssertion): boolean {
    const expected = this.controlPlaneUrl;
    const audience = decoded.claims.aud;
    const values = Array.isArray(audience) ? audience : [audience];
    return values.some((value) => {
      const candidate = stringClaim(value);
      return candidate !== null && candidate.replace(/\/+$/, '') === expected;
    });
  }

  /**
   * Claim the `jti` for the rest of the token's life. Losing the race means the
   * assertion has already been used, which is a replay whether or not the first
   * use was legitimate.
   *
   * TODO(remove after #162 has been live once): a marker written before the
   * cache prefixed its keys is invisible to `setIfAbsent`, so an assertion used
   * in the five and a half minutes before that deploy could otherwise be used
   * once more after it. See `LegacyReplayMarkerPort`.
   */
  private async burn(hostId: string, jti: string, expiresAt: Date, now: Date): Promise<void> {
    if (await this.legacyMarkers.isBurned(hostId, jti)) throw this.rejected('already used');
    const ttlSeconds = Math.max(
      1,
      Math.ceil(Time.fromDate(expiresAt).since(Time.fromDate(now)).toSeconds()) +
        CLOCK_SKEW_SECONDS,
    );
    const claimed = await this.cache.setIfAbsent(
      `${REPLAY_KEY_PREFIX}:${hostId}:${jti}`,
      now.toISOString(),
      ttlSeconds,
    );
    if (!claimed) throw this.rejected('already used');
  }

  private get controlPlaneUrl(): string {
    return (this.configService.get<string>('hosts.controlPlaneUrl') ?? '').replace(/\/+$/, '');
  }

  /** The reason is a `detail` for an operator's log, never a branch a caller can take. */
  private rejected(reason: string): AppError {
    return new HostAssertionRejectedError({ detail: reason });
  }
}

function stringClaim(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The instant a NumericDate claim names; null when it names none. A number past
 * the `Date` range counts as none: every bound compared against an invalid
 * date is false, so it would read as inside all of them.
 */
function instantClaim(value: unknown): Date | null {
  if (typeof value !== 'number') return null;
  const at = new Date(value * 1000);
  return Number.isNaN(at.getTime()) ? null : at;
}
