import { Injectable } from '@nestjs/common';
import type { GithubTokenCheck, GithubTokenRecord } from './database/github-token.repository.port';
import type { TokenRepository } from './domain/github-token.types';
import type {
  GithubTokenReadsResponseDto,
  GithubTokenResponseDto,
} from './dtos/github-token.response.dto';
import type { GithubTokenInspection } from './infrastructure/github-tokens.port';
import type { GithubTokenView } from './queries/find-github-tokens/find-github-tokens.query';

/** A person's tokens on the wire (everything but the secret) and as they are kept. Pure: no DI, no I/O. */
@Injectable()
export class GithubTokenMapper {
  toResponse(token: GithubTokenRecord, usable: boolean): GithubTokenResponseDto {
    return {
      id: token.id,
      label: token.label,
      kind: token.kind,
      login: token.login,
      scopes: token.scopes,
      expiresAt: token.expiresAt?.toISOString() ?? null,
      checkedAt: token.checkedAt.toISOString(),
      refusedAt: token.refusedAt?.toISOString() ?? null,
      usable,
      repositories: token.repositories
        .filter((repository) => !repository.archived)
        .map((repository) => ({
          githubRepoId: repository.githubRepoId,
          fullName: repository.fullName,
          private: repository.private,
        })),
      createdAt: token.createdAt.toISOString(),
    };
  }

  /** A token as its reads answer it: with whether it can be chosen to read now. */
  toView(token: GithubTokenRecord, usable: boolean): GithubTokenView {
    return { token, usable };
  }

  /** What a check of the token found, in the shape it is kept in. */
  toCheck(inspection: GithubTokenInspection, now: Date): GithubTokenCheck {
    return {
      kind: inspection.kind,
      githubUserId: inspection.githubUserId,
      login: inspection.login,
      scopes: inspection.scopes,
      expiresAt: inspection.expiresAt,
      repositories: inspection.repositories.map((repository) => ({
        githubRepoId: repository.githubRepoId,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        private: repository.private,
        archived: repository.archived,
      })),
      checkedAt: now,
    };
  }

  toReads(repository: TokenRepository): GithubTokenReadsResponseDto {
    return {
      githubRepoId: repository.githubRepoId,
      fullName: repository.fullName,
      private: repository.private,
      tokenId: repository.tokenId,
      pinned: repository.pinned,
    };
  }

  /**
   * The GitHub user ids a person acts as, as strings, each once: the account
   * they connected (`grantUserId`, absent when none) and the one behind each
   * of their tokens.
   */
  toUserIds(
    grantUserId: number | null,
    tokens: readonly Pick<GithubTokenRecord, 'githubUserId'>[],
  ): string[] {
    const ids = [grantUserId, ...tokens.map((token) => token.githubUserId)];
    return [...new Set(ids.filter((id): id is number => id !== null).map(String))];
  }
}
