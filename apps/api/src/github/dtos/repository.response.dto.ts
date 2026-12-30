import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';

/**
 * Nothing here is stored, so `githubRepoId` is the only durable handle: a
 * checkout keys on it and keeps the name only as a display snapshot.
 */
export class RepositoryResponseDto {
  @ApiProperty({ description: 'GitHub’s own repository id.', example: 831004242 })
  githubRepoId!: number;

  @ApiProperty({ example: 'oppenheimer' })
  name!: string;

  @ApiProperty({ example: 'acme-labs/oppenheimer' })
  fullName!: string;

  @ApiProperty({ example: 'main', description: 'Offered as the default base branch.' })
  defaultBranch!: string;

  @ApiProperty()
  private!: boolean;

  @ApiProperty({ description: 'Archived on GitHub: readable, but pushes are refused.' })
  archived!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When GitHub last saw a push, for ordering the picker.',
  })
  pushedAt!: string | null;
}

export class RepositoryBranchResponseDto {
  @ApiProperty({ example: 'main' })
  name!: string;

  @ApiProperty({ example: 'd6cd1e2bd19e03a81132a23b2025920577f84e37' })
  commitSha!: string;

  @ApiProperty({ description: 'Whether a branch protection rule applies.' })
  protected!: boolean;

  @ApiProperty({ description: 'Whether this is the repository’s default branch.' })
  isDefault!: boolean;
}

/** Where the page is in the listing `q` keeps. */
export class RepositoryListMetaDto {
  @ApiProperty({ type: 'integer', description: 'Rows `q` keeps, across every page.' })
  total!: number;

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', description: 'Rows per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({ type: 'integer', description: 'Pages `q` fills at this `limit`.' })
  totalPages!: number;
}

/** The same, of a listing GitHub gives a bounded number of pages of. */
export class CappedRepositoryListMetaDto extends RepositoryListMetaDto {
  @ApiProperty({
    description:
      'GitHub lists more than the ten thousand rows this API reads: `total` counts the ones read, and one that is missing may still exist.',
  })
  stoppedShort!: boolean;
}

/** One page of the repositories an installation covers, in GitHub's order. */
export class RepositoryPageResponseDto extends PaginatedResponseDto(
  RepositoryResponseDto,
  CappedRepositoryListMetaDto,
) {}

/** One page of a repository's branches, the default first. */
export class RepositoryBranchPageResponseDto extends PaginatedResponseDto(
  RepositoryBranchResponseDto,
  CappedRepositoryListMetaDto,
) {}
