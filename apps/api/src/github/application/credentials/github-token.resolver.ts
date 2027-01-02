import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError, Clock, loggedError } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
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

  /** The tokens already warned of: one that does not open is met on every read, minute after minute. */
  private readonly warnedOf = new Set<string>();

  isConfigured(): boolean {
    return this.sealer.isConfigured();
  }

  async findOwn(userId: UserId): Promise<GithubTokenRecord[]> {
    return this.tokens.findOwn(userId);
  }

  findOwnPage(userId: UserId, page: ListPageRequest): Promise<ListPage<GithubTokenRecord>> {
    return this.tokens.findOwnPage(userId, page);
  }

  /** Asks GitHub about the token first; nothing is kept from one GitHub refuses. */
  async add(userId: UserId, label: string, secret: string, now: Date): Promise<string> {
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
   * now refuses is marked, so it stops being chosen, and the refusal answered.
   * One this server cannot open is answered the same way and left as it is: GitHub
   * refused nothing, and the key it was sealed under may come back.
   */
  async recheck(userId: UserId, id: string, now: Date): Promise<void> {
    this.assertConfigured();
    const token = await this.requireOwn(userId, id);
    const secret = this.opened(token);
    if (secret === null) {
      throw new GithubTokenRefusedError({
        detail: `This server can no longer open token ${token.label}: remove it and add it again`,
      });
    }
    let inspection: GithubTokenInspection;
    try {
      inspection = await this.github.inspect(secret);
    } catch (error) {
      if (error instanceof AppError && error.code === GithubErrors.TOKEN_REFUSED.code) {
        await this.tokens.recordRefusal(userId, id, now);
      }
      throw error;
    }
    await this.tokens.recordCheck(userId, id, tokenCheckOf(inspection, now));
  }

  async relabel(userId: UserId, id: string, label: string): Promise<void> {
    const renamed = await this.tokens.relabel(userId, id, label);
    if (renamed === 'label_taken') throw labelTaken(label);
    if (!renamed) throw notFound(id);
  }

  async remove(userId: UserId, id: string): Promise<void> {
    if (!(await this.tokens.delete(userId, id))) throw notFound(id);
  }

  /** Pins the token to the repository; it must be the person's, and open it. */
  async pin(userId: UserId, githubRepoId: number, tokenId: string): Promise<void> {
    const token = await this.requireOwn(userId, tokenId);
    if (!token.repositories.some((repository) => repository.githubRepoId === githubRepoId)) {
      const detail = `Token ${token.label} does not open repository ${githubRepoId}`;
      throw new GithubNoTokenForRepositoryError({
        detail: token.stoppedShort ? `${detail}${PAST_THE_LIMIT}` : detail,
      });
    }
    await this.tokens.pin(userId, { githubRepoId, tokenId });
  }

  async unpin(userId: UserId, githubRepoId: number): Promise<void> {
    await this.tokens.unpin(userId, githubRepoId);
  }

  /**
   * Every repository the person's tokens open, archived ones aside, each with
   * the token that reads it now. A repository only a refused or expired token
   * opens is still listed, with no token, so its watch and its rows can say
   * which token to replace. `stoppedShort` when one of the tokens opens more
   * than a check keeps, so a repository missing here may still be opened. A token
   * this server can no longer open still counts here, though `credentialFor`
   * passes over it (B-34).
   */
  async repositoriesOf(userId: UserId, now: Date): Promise<GithubListRead<TokenRepository>> {
    const { items, stoppedShort } = choicesOf(await this.held(userId), now);
    return { items: items.map(toTokenRepository), stoppedShort };
  }

  /** One repository the person's tokens open; `GITHUB_023` when none does. */
  async repositoryOf(userId: UserId, githubRepoId: number, now: Date): Promise<TokenRepository> {
    return toTokenRepository(choiceFor(await this.held(userId), githubRepoId, now));
  }

  /**
   * The credential that reads the repository now, counted against the person
   * the token belongs to. `GITHUB_023` when no token of theirs that still works
   * opens it. A token this server cannot open is passed over for the next one,
   * and left as it is.
   */
  async credentialFor(userId: UserId, githubRepoId: number, now: Date): Promise<GithubCredential> {
    this.assertConfigured();
    const held = await this.held(userId);
    const unopened = new Set<string>();
    let { token } = choiceFor(held, githubRepoId, now);
    while (token) {
      const secret = this.opened(token);
      if (secret !== null) return this.credentialOf(token, secret);
      unopened.add(token.id);
      token = tokenFor(held, githubRepoId, now, unopened);
    }
    throw noToken(githubRepoId);
  }

  private credentialOf(
    { userId, id, githubUserId }: GithubTokenRecord,
    secret: string,
  ): GithubCredential {
    return {
      token: secret,
      bucket: `user:${githubUserId}`,
      cacheScope: `token:${id}`,
      // A token revoked on GitHub stops being chosen at once, and another
      // that opens the repository takes over on the next read.
      onUnauthorized: () => this.tokens.recordRefusal(userId, id, this.clock.now().toDate()),
    };
  }

  /** The one place the person's tokens and pins are loaded to be chosen from. */
  private async held(userId: UserId): Promise<HeldTokens> {
    const [tokens, pins] = await Promise.all([
      this.tokens.findOwn(userId),
      this.tokens.findPins(userId),
    ]);
    return {
      tokens,
      candidates: tokens.map(candidateOf),
      pinOf: new Map(pins.map((pin) => [pin.githubRepoId, pin.tokenId])),
    };
  }

  /** Whether the token is one GitHub still accepts, for the settings list; not whether this server can open it. */
  isUsable(token: GithubTokenRecord, now: Date): boolean {
    return isUsable(candidateOf(token), now);
  }

  /** One of the person's tokens; `GITHUB_019` when they have no such token. */
  async requireOwn(userId: UserId, id: string): Promise<GithubTokenRecord> {
    const token = await this.tokens.findOneOwn(userId, id);
    if (token.isNone()) throw notFound(id);
    return token.unwrap();
  }

  /** Null for a token sealed under a key this server does not have. */
  private opened(token: GithubTokenRecord): string | null {
    try {
      return this.sealer.open(token.tokenSealed);
    } catch (error) {
      if (this.warnedOf.has(token.id)) return null;
      this.warnedOf.add(token.id);
      this.logger.warn({
        message: 'A GitHub token could not be opened; the person must add it again',
        userId: token.userId,
        tokenId: token.id,
        reason: loggedError(error),
      });
      return null;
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

/** What a person holds to read with: their tokens, as the policy reads them too, and their pins. */
interface HeldTokens {
  tokens: readonly GithubTokenRecord[];
  candidates: readonly TokenCandidate[];
  pinOf: ReadonlyMap<number, string>;
}

/** Each repository the tokens open, archived ones aside, with the token that reads it. */
function choicesOf(held: HeldTokens, now: Date): GithubListRead<TokenChoice> {
  const seen = new Map<number, TokenChoice['repository']>();
  for (const token of held.tokens) {
    for (const repository of token.repositories) {
      if (!repository.archived && !seen.has(repository.githubRepoId)) {
        seen.set(repository.githubRepoId, repository);
      }
    }
  }
  const items = [...seen.values()].map((repository) => {
    const token = tokenFor(held, repository.githubRepoId, now);
    const pinned = token !== null && token.id === held.pinOf.get(repository.githubRepoId);
    return { repository, token, pinned };
  });
  return { items, stoppedShort: held.tokens.some((token) => token.stoppedShort) };
}

function choiceFor(held: HeldTokens, githubRepoId: number, now: Date): TokenChoice {
  const { items, stoppedShort } = choicesOf(held, now);
  const choice = items.find((candidate) => candidate.repository.githubRepoId === githubRepoId);
  if (!choice) throw noToken(githubRepoId, stoppedShort);
  return choice;
}

/** The token the policy picks for the repository, `without` the ones this server could not open. */
function tokenFor(
  { tokens, candidates, pinOf }: HeldTokens,
  githubRepoId: number,
  now: Date,
  without: ReadonlySet<string> = new Set(),
): GithubTokenRecord | null {
  const left = candidates.filter((candidate) => !without.has(candidate.id));
  const chosen = chooseToken(githubRepoId, left, pinOf.get(githubRepoId) ?? null, now);
  return tokens.find((token) => token.id === chosen?.id) ?? null;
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
