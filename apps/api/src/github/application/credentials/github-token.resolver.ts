import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError, Clock, loggedError } from '@oppenheimer/backend-core';
import type { ListPage, ListPageRequest } from '../../../config/list-page';
import type {
  GithubTokenRecord,
  GithubTokenRepositoryPort,
} from '../../database/github-token.repository.port';
import { GithubErrors } from '../../domain/github.errors';
import type { TokenRepository } from '../../domain/github-token.types';
import { chooseToken, isUsable, type TokenCandidate } from '../../domain/token-key.policy';
import { GITHUB_TOKEN_REPOSITORY, GITHUB_TOKENS, USER_TOKEN_SEALER } from '../../github.di-tokens';
import type { GithubListRead } from '../../infrastructure/github-app.port';
import type { GithubCredential } from '../../infrastructure/github-pulls.port';
import {
  type GithubTokenInspection,
  type GithubTokensPort,
  MAX_TOKEN_REPOSITORIES,
} from '../../infrastructure/github-tokens.port';
import type { UserTokenSealerPort } from '../../infrastructure/user-token-sealer.port';
import {
  GithubNoTokenForRepositoryError,
  GithubTokenLabelTakenError,
  GithubTokenNotFoundError,
  GithubTokenRefusedError,
  GithubTokensNotConfiguredError,
} from '../github-errors.factory';
import { tokenCheckOf } from './github-token-check.factory';

/**
 * A person's own GitHub tokens: adding and checking them against GitHub, and
 * which one reads a repository no installation covers. The secrets are opened
 * here and nowhere else, and only into a {@link GithubCredential} for one read.
 */
@Injectable()
export class GithubTokenResolver {
  private readonly logger = new Logger(GithubTokenResolver.name);

  constructor(
    @Inject(GITHUB_TOKEN_REPOSITORY)
    private readonly tokens: GithubTokenRepositoryPort,
    @Inject(GITHUB_TOKENS)
    private readonly github: GithubTokensPort,
    @Inject(USER_TOKEN_SEALER)
    private readonly sealer: UserTokenSealerPort,
    private readonly clock: Clock,
  ) {}

  isConfigured(): boolean {
    return this.sealer.isConfigured();
  }

  async findOwn(userId: string): Promise<GithubTokenRecord[]> {
    return this.tokens.findOwn(userId);
  }

  findOwnPage(userId: string, page: ListPageRequest): Promise<ListPage<GithubTokenRecord>> {
    return this.tokens.findOwnPage(userId, page);
  }

  /** Asks GitHub about the token first; nothing is kept from one GitHub refuses. */
  async add(userId: string, label: string, secret: string, now: Date): Promise<string> {
    this.assertConfigured();
    const inspection = await this.github.inspect(secret);
    const added = await this.tokens.insert({
      userId,
      label,
      tokenSealed: this.sealer.seal(secret),
      ...tokenCheckOf(inspection, now),
    });
    if (added === 'label_taken') throw labelTaken(label);
    return added.id;
  }

  /**
   * Asks GitHub again what the token opens and when it expires. A token GitHub
   * now refuses is marked, so it stops being chosen, and the refusal answered;
   * so is one sealed under a key this server no longer has.
   */
  async recheck(userId: string, id: string, now: Date): Promise<void> {
    this.assertConfigured();
    const token = await this.requireOwn(userId, id);
    let inspection: GithubTokenInspection;
    try {
      inspection = await this.github.inspect(this.openedToCheck(token));
    } catch (error) {
      if (error instanceof AppError && error.code === GithubErrors.TOKEN_REFUSED.code) {
        await this.tokens.recordRefusal(userId, id, now);
      }
      throw error;
    }
    await this.tokens.recordCheck(userId, id, tokenCheckOf(inspection, now));
  }

  async relabel(userId: string, id: string, label: string): Promise<void> {
    const renamed = await this.tokens.relabel(userId, id, label);
    if (renamed === 'label_taken') throw labelTaken(label);
    if (!renamed) throw notFound(id);
  }

  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.tokens.delete(userId, id))) throw notFound(id);
  }

  /** Pins the token to the repository; it must be the person's, and open it. */
  async pin(userId: string, githubRepoId: number, tokenId: string): Promise<void> {
    const token = await this.requireOwn(userId, tokenId);
    if (!token.repositories.some((repository) => repository.githubRepoId === githubRepoId)) {
      const detail = `Token ${token.label} does not open repository ${githubRepoId}`;
      throw new GithubNoTokenForRepositoryError({
        detail: token.stoppedShort ? `${detail}${PAST_THE_LIMIT}` : detail,
      });
    }
    await this.tokens.pin(userId, { githubRepoId, tokenId });
  }

  async unpin(userId: string, githubRepoId: number): Promise<void> {
    await this.tokens.unpin(userId, githubRepoId);
  }

  /**
   * Every repository the person's tokens open, archived ones aside, each with
   * the token that reads it now. A repository only a refused or expired token
   * opens is still listed, with no token, so its watch and its rows can say
   * which token to replace. `stoppedShort` when one of the tokens opens more
   * than a check keeps, so a repository missing here may still be opened.
   */
  async repositoriesOf(userId: string, now: Date): Promise<GithubListRead<TokenRepository>> {
    const { items, stoppedShort } = await this.choices(userId, now);
    return { items: items.map(toTokenRepository), stoppedShort };
  }

  /** One repository the person's tokens open; `GITHUB_023` when none does. */
  async repositoryOf(userId: string, githubRepoId: number, now: Date): Promise<TokenRepository> {
    return toTokenRepository(await this.choiceFor(userId, githubRepoId, now));
  }

  /**
   * The credential that reads the repository now, counted against the person
   * the token belongs to. `GITHUB_023` when no token of theirs that still works
   * opens it. A token sealed under a key this server no longer has is marked
   * refused, and the next one that opens the repository reads it.
   */
  async credentialFor(userId: string, githubRepoId: number, now: Date): Promise<GithubCredential> {
    this.assertConfigured();
    const { token } = await this.choiceFor(userId, githubRepoId, now);
    if (!token) throw noToken(githubRepoId);
    let secret: string;
    try {
      secret = this.sealer.open(token.tokenSealed);
    } catch (error) {
      this.logger.warn({
        message: 'A GitHub token could not be opened; the person must add it again',
        userId,
        tokenId: token.id,
        reason: loggedError(error),
      });
      await this.tokens.recordRefusal(userId, token.id, now);
      return this.credentialFor(userId, githubRepoId, now);
    }
    return {
      token: secret,
      bucket: `user:${token.githubUserId}`,
      cacheScope: `token:${token.id}`,
      // A token revoked on GitHub stops being chosen at once, and another
      // that opens the repository takes over on the next read.
      onUnauthorized: () => this.tokens.recordRefusal(userId, token.id, this.clock.now().toDate()),
    };
  }

  /**
   * The one place the person's tokens and pins are loaded and the policy asked:
   * each repository they open, archived ones aside, with the token that reads it.
   */
  private async choices(userId: string, now: Date): Promise<GithubListRead<TokenChoice>> {
    const [tokens, pins] = await Promise.all([
      this.tokens.findOwn(userId),
      this.tokens.findPins(userId),
    ]);
    const candidates = tokens.map(candidateOf);
    const pinOf = new Map(pins.map((pin) => [pin.githubRepoId, pin.tokenId]));
    const seen = new Map<number, TokenChoice['repository']>();
    for (const token of tokens) {
      for (const repository of token.repositories) {
        if (!repository.archived && !seen.has(repository.githubRepoId)) {
          seen.set(repository.githubRepoId, repository);
        }
      }
    }
    const items = [...seen.values()].map((repository) => {
      const pinnedId = pinOf.get(repository.githubRepoId) ?? null;
      const chosen = chooseToken(repository.githubRepoId, candidates, pinnedId, now);
      const token = tokens.find((candidate) => candidate.id === chosen?.id) ?? null;
      return { repository, token, pinned: token !== null && token.id === pinnedId };
    });
    return { items, stoppedShort: tokens.some((token) => token.stoppedShort) };
  }

  private async choiceFor(userId: string, githubRepoId: number, now: Date): Promise<TokenChoice> {
    const { items, stoppedShort } = await this.choices(userId, now);
    const choice = items.find((candidate) => candidate.repository.githubRepoId === githubRepoId);
    if (!choice) throw noToken(githubRepoId, stoppedShort);
    return choice;
  }

  /** Whether the token is one GitHub still accepts, for the settings list. */
  isUsable(token: GithubTokenRecord, now: Date): boolean {
    return isUsable(candidateOf(token), now);
  }

  /** One of the person's tokens; `GITHUB_019` when they have no such token. */
  async requireOwn(userId: string, id: string): Promise<GithubTokenRecord> {
    const token = await this.tokens.findOneOwn(userId, id);
    if (token.isNone()) throw notFound(id);
    return token.unwrap();
  }

  /** The secret of a token being checked; one that cannot be opened is answered as one GitHub refuses. */
  private openedToCheck(token: GithubTokenRecord): string {
    try {
      return this.sealer.open(token.tokenSealed);
    } catch (error) {
      throw new GithubTokenRefusedError({
        detail: `This server can no longer open token ${token.label}: add it again`,
        cause: error,
      });
    }
  }

  private assertConfigured(): void {
    if (this.isConfigured()) return;
    throw new GithubTokensNotConfiguredError({
      detail: 'Set GITHUB_USER_TOKEN_KEY to keep GitHub tokens on this server.',
    });
  }
}

/** A repository the person's tokens open, and the token that reads it now; null when none still works. */
interface TokenChoice {
  repository: GithubTokenRecord['repositories'][number];
  token: GithubTokenRecord | null;
  pinned: boolean;
}

function toTokenRepository({ repository, token, pinned }: TokenChoice): TokenRepository {
  return {
    githubRepoId: repository.githubRepoId,
    name: repository.name,
    fullName: repository.fullName,
    defaultBranch: repository.defaultBranch,
    private: repository.private,
    tokenId: token?.id ?? null,
    pinned,
  };
}

/** What a refusal adds when the repository may only be past what a check of a token keeps. */
const PAST_THE_LIMIT = ` among the ${MAX_TOKEN_REPOSITORIES} pushed to last, which is all a check of a token reads`;

function noToken(githubRepoId: number, stoppedShort = false): AppError {
  const detail = `No GitHub token of yours that still works opens repository ${githubRepoId}`;
  return new GithubNoTokenForRepositoryError({
    detail: stoppedShort ? `${detail}${PAST_THE_LIMIT}` : detail,
  });
}

function candidateOf(token: GithubTokenRecord): TokenCandidate {
  return {
    id: token.id,
    repositoryIds: token.repositories.map((repository) => repository.githubRepoId),
    createdAt: token.createdAt,
    expiresAt: token.expiresAt,
    refusedAt: token.refusedAt,
  };
}

function notFound(id: string): AppError {
  return new GithubTokenNotFoundError({ detail: `No GitHub token with id ${id}` });
}

function labelTaken(label: string): AppError {
  return new GithubTokenLabelTakenError({
    detail: `You already have a GitHub token labelled "${label}"`,
  });
}
