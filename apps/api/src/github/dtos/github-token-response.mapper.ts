import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { githubTokenCursor } from '../application/github-list-cursor.policy';
import type { GithubTokenRecord } from '../database/github-token.repository.port';
import type { TokenRepository } from '../domain/github-token.types';
import { listingPageOf } from '../domain/listing-page.policy';
import type { GithubListRead } from '../infrastructure/github-app.port';
import type {
  GithubTokenPageResponseDto,
  GithubTokenReadsPageResponseDto,
  GithubTokenReadsResponseDto,
  GithubTokenResponseDto,
} from './github-token.response.dto';

/** A person's tokens on the wire (everything but the secret). */
@Injectable()
export class GithubTokenResponseMapper {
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

  toReads(repository: TokenRepository): GithubTokenReadsResponseDto {
    return {
      githubRepoId: repository.githubRepoId,
      fullName: repository.fullName,
      private: repository.private,
      tokenId: repository.tokenId,
      pinned: repository.pinned,
    };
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
