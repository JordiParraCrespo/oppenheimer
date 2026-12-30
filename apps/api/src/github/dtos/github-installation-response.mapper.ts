import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { installationCursor } from '../application/github-list-cursor.policy';
import type { GithubInstallationEntity } from '../domain/github-installation.entity';
import { defaultBranchFirst, listingPageOf } from '../domain/listing-page.policy';
import type {
  GithubBranch,
  GithubBranchListing,
  GithubListRead,
  GithubRepository,
} from '../infrastructure/github-app.port';
import type { InstallationPageResponseDto } from './installation.response.dto';
import { InstallationResponseDto } from './installation.response.dto';
import {
  type RepositoryBranchPageResponseDto,
  RepositoryBranchResponseDto,
  type RepositoryPageResponseDto,
  RepositoryResponseDto,
} from './repository.response.dto';

function listMetaOf(total: number, query: { page: number; limit: number }) {
  return {
    total,
    page: query.page,
    limit: query.limit,
    totalPages: Math.ceil(total / query.limit),
  };
}

/** The installation, and the repositories and branches the adapter read from GitHub, as the routes publish them. */
@Injectable()
export class GithubInstallationResponseMapper
  implements ResponseMapper<GithubInstallationEntity, InstallationResponseDto>
{
  toResponse(entity: GithubInstallationEntity): InstallationResponseDto {
    const dto = new InstallationResponseDto();
    dto.id = entity.id;
    dto.organizationId = entity.organizationId;
    dto.githubInstallationId = entity.githubInstallationId;
    dto.accountLogin = entity.accountLogin;
    dto.accountType = entity.accountType;
    dto.repositorySelection = entity.repositorySelection;
    dto.installedByUserId = entity.installedByUserId;
    dto.suspendedAt = entity.suspendedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toRepositoryResponse(repository: GithubRepository): RepositoryResponseDto {
    const dto = new RepositoryResponseDto();
    dto.githubRepoId = repository.githubRepoId;
    dto.name = repository.name;
    dto.fullName = repository.fullName;
    dto.defaultBranch = repository.defaultBranch;
    dto.private = repository.private;
    dto.archived = repository.archived;
    dto.pushedAt = repository.pushedAt;
    return dto;
  }

  toBranchResponse(branch: GithubBranch, defaultBranch: string): RepositoryBranchResponseDto {
    const dto = new RepositoryBranchResponseDto();
    dto.name = branch.name;
    dto.commitSha = branch.commitSha;
    dto.protected = branch.protected;
    dto.isDefault = branch.name === defaultBranch;
    return dto;
  }

  /** The page `query` asks for of an installation's whole listing; `ids` keeps only those. */
  toRepositoryPage(
    { items: repositories, stoppedShort }: GithubListRead<GithubRepository>,
    query: { q?: string; ids?: readonly number[]; page: number; limit: number },
  ): RepositoryPageResponseDto {
    const named = query.ids
      ? repositories.filter((repository) => query.ids?.includes(repository.githubRepoId))
      : repositories;
    const found = listingPageOf(named, (repository) => repository.fullName, query);
    return {
      data: found.items.map((repository) => this.toRepositoryResponse(repository)),
      meta: { ...listMetaOf(found.total, query), stoppedShort },
    };
  }

  /** The page `query` asks for of a repository's whole branch listing, the default first. */
  toBranchPage(
    listing: GithubBranchListing,
    query: { q?: string; page: number; limit: number },
  ): RepositoryBranchPageResponseDto {
    const found = listingPageOf(
      defaultBranchFirst(listing.items, listing.defaultBranch),
      (branch) => branch.name,
      query,
    );
    return {
      data: found.items.map((branch) => this.toBranchResponse(branch, listing.defaultBranch)),
      meta: { ...listMetaOf(found.total, query), stoppedShort: listing.stoppedShort },
    };
  }

  toPageResponse(
    page: ListPage<GithubInstallationEntity>,
    limit: number,
  ): InstallationPageResponseDto {
    return toListPageResponse(page, limit, installationCursor.encode, (row) =>
      this.toResponse(row),
    );
  }
}
