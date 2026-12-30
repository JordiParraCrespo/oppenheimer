import {
  cappedRepositoryListMetaSchema,
  repositoryBranchPageResponseSchema,
  repositoryBranchResponseSchema,
  repositoryListMetaSchema,
  repositoryPageResponseSchema,
  repositoryResponseSchema,
} from '@oppenheimer/api-contracts/github';
import { createZodDto } from 'nestjs-zod';

/**
 * Nothing here is stored, so `githubRepoId` is the only durable handle: a
 * checkout keys on it and keeps the name only as a display snapshot.
 */
export class RepositoryResponseDto extends createZodDto(repositoryResponseSchema) {}

export class RepositoryBranchResponseDto extends createZodDto(repositoryBranchResponseSchema) {}

/** Where the page is in the listing `q` keeps. */
export class RepositoryListMetaDto extends createZodDto(repositoryListMetaSchema) {}

/** The same, of a listing GitHub gives a bounded number of pages of. */
export class CappedRepositoryListMetaDto extends createZodDto(cappedRepositoryListMetaSchema) {}

/** One page of the repositories an installation covers, in GitHub's order. */
export class RepositoryPageResponseDto extends createZodDto(repositoryPageResponseSchema) {}

/** One page of a repository's branches, the default first. */
export class RepositoryBranchPageResponseDto extends createZodDto(
  repositoryBranchPageResponseSchema,
) {}
