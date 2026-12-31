import { Injectable } from '@nestjs/common';
import {
  type CacheKey,
  CacheService,
  cacheKey,
  issueSingleUseTicket,
} from '@oppenheimer/backend-cache';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { GithubInstallStateRejectedError } from '../github-errors.factory';

/**
 * Fifteen minutes. The reader may spend a while on GitHub's repository picker,
 * and single use is the real control — the lifetime only bounds how long a
 * state nobody redeemed lingers.
 */
export const INSTALL_STATE_TTL_SECONDS = 900;

interface InstallState {
  userId: UserId;
  organizationId: OrganizationId;
}

function installStateKey(state: string): CacheKey<InstallState> {
  return cacheKey('github:install-state', state);
}

export interface MintedInstallState {
  state: string;
  expiresAt: Date;
}

/**
 * The OAuth `state` of a GitHub App install: minted when a person starts one,
 * echoed back by GitHub on the redirect, redeemed by `POST /installations`.
 * The redirect's `code` binds the claim to a GitHub account, not to the
 * console user whose browser posts it; the state ties it to an install this
 * person started, in this workspace, so a half-finished callback URL cannot
 * connect someone's installation to whoever opens it.
 *
 * A Redis key, not a table: a quarter-hour life earns no row. Minted with
 * `SET … NX` and redeemed with an atomic read-and-delete, so it is single use.
 */
@Injectable()
export class InstallStateResolver {
  constructor(private readonly cache: CacheService) {}

  async mint(userId: UserId, organizationId: OrganizationId): Promise<MintedInstallState> {
    const issued = await issueSingleUseTicket(
      this.cache,
      installStateKey,
      { userId, organizationId },
      INSTALL_STATE_TTL_SECONDS,
    );
    if (!issued) throw new GithubInstallStateRejectedError();
    return { state: issued.ticket, expiresAt: issued.expiresAt };
  }

  /**
   * Consumes `state`, and throws unless it was minted for exactly this person
   * in this workspace. The key is spent even on a mismatch, so a wrong guess
   * cannot be retried against it; and every failure is the same `GITHUB_011`,
   * with no detail saying which.
   */
  async redeem(state: string, userId: UserId, organizationId: OrganizationId): Promise<void> {
    const claim = await this.cache.take(installStateKey(state));
    if (!claim || claim.userId !== userId || claim.organizationId !== organizationId) {
      throw new GithubInstallStateRejectedError();
    }
  }
}
