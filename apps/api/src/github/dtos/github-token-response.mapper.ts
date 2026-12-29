import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { ListPage } from '../config/list-page';
import { toListPageResponse } from '../config/list-page.dto';
import { githubTokenCursor } from './application/github-list-cursor.policy';
import type { GithubTokenCheck, GithubTokenRecord } from './database/github-token.repository.port';
import type { TokenRepository } from './domain/github-token.types';
import { listingPageOf } from './domain/listing-page.policy';
import type {
  GithubTokenPageResponseDto,
  GithubTokenReadsPageResponseDto,
  GithubTokenReadsResponseDto,
  GithubTokenResponseDto,
} from './dtos/github-token.response.dto';
import type { GithubListRead } from './infrastructure/github-app.port';
import type { GithubTokenInspection } from './infrastructure/github-tokens.port';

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
      stoppedShort: token.stoppedShort,
      createdAt: token.createdAt.toISOString(),
    };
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
      stoppedShort: inspection.stoppedShort,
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

  toPageResponse(
    page: ListPage<{ token: GithubTokenRecord; usable: boolean }>,
    limit: number,
  ): GithubTokenPageResponseDto {
    return toListPageResponse(page, limit, githubTokenCursor.encode, ({ token, usable }) =>
      this.toResponse(token, usable),
    );
  }

  /**
   * One page of the repositories a person's tokens open, by name and then by
   * GitHub's id, so the order is total whichever token named a repository first.
   */
  toReadsPage(
    { items: repositories, stoppedShort }: GithubListRead<TokenRepository>,
    query: { page: number; limit: number },
  ): GithubTokenReadsPageResponseDto {
    const ordered = [...repositories].sort(
      (a, b) => a.fullName.localeCompare(b.fullName) || a.githubRepoId - b.githubRepoId,
    );
    const found = listingPageOf(ordered, (repository) => repository.fullName, query);
    return {
      data: found.items.map((repository) => this.toReads(repository)),
      meta: {
        ...toPageMeta({ count: found.total, page: query.page, limit: query.limit }),
        stoppedShort,
      },
    };
  }
}
