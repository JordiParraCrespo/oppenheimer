import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { nullableEnum, PaginatedResponseDto } from '@oppenheimer/backend-core';
import { CODING_AGENT_IDS } from '@oppenheimer/shared/agents';

/** One repository a project holds, in the project's order. */
export class ProjectRepositoryResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Our `github_installation` row, not GitHub’s number.',
  })
  installationId!: string;

  @ApiProperty({
    description: 'GitHub’s repository id, as a string because the column is a bigint.',
    type: String,
    example: '821374923',
  })
  githubRepoId!: string;

  @ApiProperty({
    description: '`owner/repo` as GitHub spelled it when the project was last saved. Display only.',
    example: 'acme/xrp-mobile',
  })
  repositoryFullName!: string;

  @ApiProperty({ description: 'What a session’s branch is created from.', example: 'main' })
  baseBranch!: string;

  @ApiProperty({ description: 'Offered to a new session. The API never applies it.' })
  isDefault!: boolean;
}

export class ProjectResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({
    description: 'Display name. Free to change; the slug does not follow it.',
    example: 'xrp-mobile',
  })
  name!: string;

  @ApiProperty({
    description:
      'The project’s stable handle, derived once from its first name. It never changes and is never reissued, archived projects included.',
    example: 'xrp-mobile',
  })
  slug!: string;

  @ApiProperty({ type: [ProjectRepositoryResponseDto] })
  repositories!: ProjectRepositoryResponseDto[];

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'The host a new session is offered. A suggestion, never a grant: a session on it still needs the caller to be able to use it.',
  })
  defaultHostId!: string | null;

  // The enum is the contract: a default agent is written only through
  // `codingAgentSchema`, so a stored one is always a catalog id.
  @ApiPropertyOptional({
    ...nullableEnum(CODING_AGENT_IDS),
    description: 'The agent a new session is offered, from the coding-agent catalog.',
    example: 'claude-code',
  })
  defaultAgent!: string | null;

  @ApiProperty({
    description:
      'The workspace’s Unassigned project: where a session that names no project is listed. One per workspace; it cannot be renamed or archived.',
  })
  isUnassigned!: boolean;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class ProjectPageMetaDto {
  @ApiProperty({ type: 'integer', description: 'How many projects match the filters in all.' })
  total!: number;

  @ApiProperty({ type: 'integer', description: 'Projects per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor`, with the same filters, for the page after this one. Null on the last page.',
  })
  nextCursor!: string | null;
}

/** One page of the projects, newest first. */
export class ProjectPageResponseDto extends PaginatedResponseDto(
  ProjectResponseDto,
  ProjectPageMetaDto,
) {}
