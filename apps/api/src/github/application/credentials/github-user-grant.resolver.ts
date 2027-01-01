import { Inject, Injectable, Logger } from '@nestjs/common';
import { acquireLock, type CacheLock, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { AppError, Clock, Duration, loggedError, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type {
  GithubUserGrantRecord,
  GithubUserGrantRepositoryPort,
} from '../../database/github-user-grant.repository.port';
import { GithubErrors } from '../../domain/github.errors';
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
import { GithubUpstreamFailedError } from '../github-errors.factory';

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
 * to connect GitHub again; nothing falls back to acting as somebody else. One GitHub
 * could not answer about is kept.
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

  /** A token to act as the person with, refreshed when it is about to lapse; null when there is none.
   * Throws when there is one that could not be renewed just now. */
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
      throw notRenewed(error);
    }
    if (!lock) {
      // Another request holds the refresh: read what it stored, and never drop the grant over a race.
      await new Promise((resolve) => setTimeout(resolve, OTHER_REFRESH_WAIT.toMilliseconds()));
      const stored = await this.grants.findByUserId(userId);
      if (stored.isNone()) return null;
      const after = stored.unwrap();
      const later = this.clock.now();
      if (isFresh(after, later)) return this.use(after, later);
      throw notRenewed();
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
   * lapse; the caller then holds the refresh lock. A grant that is of no more use is
   * dropped; one the person gave meanwhile, by connecting again, is neither
   * overwritten nor dropped. Any other failure says nothing about the grant: it is
   * kept, and the caller hears why.
   */
  private async use(grant: GithubUserGrantRecord, now: Time): Promise<GithubActor | null> {
    const fresh = isFresh(grant, now);
    if (!fresh && !isRefreshable(grant, now)) {
      return this.dropped(grant, 'The refresh token has lapsed');
    }
    const sealed = fresh ? grant.accessTokenSealed : grant.refreshTokenSealed;
    const token = sealed && this.opened(sealed);
    if (!token) return this.dropped(grant, 'It cannot be opened with the current key');
    if (fresh) return this.actorOf(grant, token);

    let tokens: GithubUserTokens;
    try {
      tokens = await this.github.refreshUserToken(token);
    } catch (error) {
      if (isCode(error, GithubErrors.AUTHORIZATION_CODE_REJECTED)) {
        return this.dropped(grant, loggedError(error));
      }
      throw isCode(error, GithubErrors.UPSTREAM_FAILED) ? notRenewed(error) : error;
    }
    await this.grants.replace(grant, { ...grant, ...this.sealed(tokens) });
    return this.actorOf(grant, tokens.accessToken);
  }

  /** What was sealed, or null when it was sealed under a key since replaced. */
  private opened(sealed: Buffer): string | null {
    try {
      return this.sealer.open(sealed);
    } catch {
      return null;
    }
  }

  private async dropped(grant: GithubUserGrantRecord, reason: string): Promise<null> {
    this.logger.warn({
      message: 'A GitHub user grant could not be used; the person must connect again',
      userId: grant.userId,
      reason,
    });
    await this.grants.drop(grant);
    return null;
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

function isCode(error: unknown, entry: { code: string }): error is AppError {
  return error instanceof AppError && error.code === entry.code;
}

/**
 * A grant that is still good and could not be renewed just now. `sent: false` says
 * that what the token was for never left, so whoever asked may ask again.
 */
function notRenewed(cause?: unknown): AppError {
  return new GithubUpstreamFailedError({
    detail: 'Your GitHub token could not be renewed just now. Try again in a moment.',
    extensions: { sent: false },
    cause,
  });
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
