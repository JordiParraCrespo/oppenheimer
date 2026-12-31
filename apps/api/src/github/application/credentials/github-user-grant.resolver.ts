import { Inject, Injectable, Logger } from '@nestjs/common';
import { acquireLock, type CacheLock, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { Clock, Duration, loggedError, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type {
  GithubUserGrantRecord,
  GithubUserGrantRepositoryPort,
} from '../../database/github-user-grant.repository.port';
import {
  GITHUB_APP,
  GITHUB_USER_GRANT_REPOSITORY,
  USER_TOKEN_SEALER,
} from '../../github.di-tokens';
import type {
  GithubAppPort,
  GithubUserIdentity,
  GithubUserTokens,
} from '../../infrastructure/github-app.port';
import type { UserTokenSealerPort } from '../../infrastructure/user-token-sealer.port';

/** Refreshed this long before GitHub's expiry, so a request never races it. */
const REFRESH_MARGIN = Duration.minutes(5);
/** One refresh per person at a time: GitHub rotates the refresh token on every use. */
const REFRESH_LOCK_SECONDS = 30;
/** How long a request that found the refresh taken waits before it reads what that one stored. */
const OTHER_REFRESH_WAIT = Duration.seconds(1);

/** A usable user token and the account it acts as. A live credential: never logged. */
export interface GithubActor {
  token: string;
  login: string;
  githubUserId: number;
}

/**
 * A person's GitHub user token: kept from the install's user authorization,
 * opened and refreshed when the Pull requests area acts in their name.
 *
 * A grant that cannot be opened (sealed under a replaced key) or refreshed
 * (revoked on GitHub, refresh token expired) is dropped, and the person is asked
 * to connect GitHub again; nothing falls back to acting as somebody else.
 */
@Injectable()
export class GithubUserGrantResolver {
  private readonly logger = new Logger(GithubUserGrantResolver.name);

  constructor(
    @Inject(GITHUB_USER_GRANT_REPOSITORY)
    private readonly grants: GithubUserGrantRepositoryPort,
    @Inject(USER_TOKEN_SEALER)
    private readonly sealer: UserTokenSealerPort,
    @Inject(GITHUB_APP)
    private readonly github: GithubAppPort,
    private readonly cache: CacheService,
    private readonly clock: Clock,
  ) {}

  /** Keeps what an install redirect handed over. Without a key there is nothing to keep it under. */
  async keep(userId: UserId, user: GithubUserIdentity, tokens: GithubUserTokens): Promise<void> {
    if (!this.sealer.isConfigured()) return;
    await this.grants.upsert({
      userId,
      githubUserId: user.githubUserId,
      login: user.login,
      ...this.sealed(tokens),
    });
  }

  /** The person's login on GitHub, or null when they have not connected. */
  async loginOf(userId: UserId): Promise<string | null> {
    const found = await this.grants.findByUserId(userId);
    return found.isSome() ? found.unwrap().login : null;
  }

  /** A token to act as the person with, refreshed when it is about to lapse; null when there is none. */
  async actorFor(userId: UserId): Promise<GithubActor | null> {
    if (!this.sealer.isConfigured()) return null;
    const found = await this.grants.findByUserId(userId);
    if (found.isNone()) return null;
    const grant = found.unwrap();
    const now = this.clock.now();
    if (isFresh(grant, now) || !isRefreshable(grant, now)) return this.use(grant, now);
    let lock: CacheLock | null;
    try {
      lock = await acquireLock(
        this.cache,
        cacheKey('github:user-grant:refresh', userId),
        REFRESH_LOCK_SECONDS,
      );
    } catch (error) {
      // Redis is down, which says nothing about the grant: it is kept, and not
      // refreshed without the lock, since two refreshes of one token lose it.
      this.logger.warn({
        message: 'A GitHub user grant could not be refreshed: its lock is unavailable',
        userId,
        reason: loggedError(error),
      });
      return null;
    }
    if (!lock) {
      // Another request holds the refresh: read what it stored, and never drop the grant over a race.
      await new Promise((resolve) => setTimeout(resolve, OTHER_REFRESH_WAIT.toMilliseconds()));
      const stored = await this.grants.findByUserId(userId);
      if (stored.isNone()) return null;
      const after = stored.unwrap();
      const later = this.clock.now();
      return isFresh(after, later) ? this.use(after, later) : null;
    }
    try {
      // Read again under the lock: a refresh that ended since the first read
      // has spent that refresh token, and GitHub would refuse it.
      const current = await this.grants.findByUserId(userId);
      return current.isSome() ? await this.use(current.unwrap(), this.clock.now()) : null;
    } finally {
      await lock.release();
    }
  }

  /**
   * Acts with the grant as it stands, refreshing it first when it is about to
   * lapse; the caller then holds the refresh lock. A grant that fails is dropped; one
   * the person gave meanwhile, by connecting again, is neither overwritten nor dropped.
   */
  private async use(grant: GithubUserGrantRecord, now: Time): Promise<GithubActor | null> {
    const { userId } = grant;
    try {
      if (isFresh(grant, now))
        return this.actorOf(grant, this.sealer.open(grant.accessTokenSealed));
      // allow(plain-error): caught below, where the grant is dropped; nobody else sees it
      if (!isRefreshable(grant, now)) throw new Error('The refresh token has lapsed');
      const tokens = await this.github.refreshUserToken(this.sealer.open(grant.refreshTokenSealed));
      await this.grants.replace(grant, { ...grant, ...this.sealed(tokens) });
      return this.actorOf(grant, tokens.accessToken);
    } catch (error) {
      this.logger.warn({
        message: 'A GitHub user grant could not be used; the person must connect again',
        userId,
        reason: loggedError(error),
      });
      await this.grants.drop(grant);
      return null;
    }
  }

  private actorOf(grant: GithubUserGrantRecord, token: string): GithubActor {
    return { token, login: grant.login, githubUserId: grant.githubUserId };
  }

  private sealed(tokens: GithubUserTokens) {
    return {
      accessTokenSealed: this.sealer.seal(tokens.accessToken),
      accessExpiresAt: tokens.accessExpiresAt,
      refreshTokenSealed: tokens.refreshToken ? this.sealer.seal(tokens.refreshToken) : null,
      refreshExpiresAt: tokens.refreshExpiresAt,
    };
  }
}

function isFresh(grant: GithubUserGrantRecord, now: Time): boolean {
  return (
    !grant.accessExpiresAt ||
    Time.fromDate(grant.accessExpiresAt).since(now).compareTo(REFRESH_MARGIN) > 0
  );
}

/** Whether it holds a refresh token GitHub would still take. */
function isRefreshable(
  grant: GithubUserGrantRecord,
  now: Time,
): grant is GithubUserGrantRecord & { refreshTokenSealed: Buffer } {
  const lapsed =
    grant.refreshExpiresAt !== null && !Time.fromDate(grant.refreshExpiresAt).isAfter(now);
  return grant.refreshTokenSealed !== null && !lapsed;
}
