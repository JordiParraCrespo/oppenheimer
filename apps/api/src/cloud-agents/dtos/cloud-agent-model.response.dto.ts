import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';

/** A model a vendor offers the caller's cloud agents, besides its own default. */
export class CloudAgentModelResponseDto {
  @ApiProperty({ example: 'grok-4.7' })
  id!: string;

  @ApiProperty({ example: 'Grok 4.7' })
  label!: string;
}

/** A repository the vendor can reach for the caller. */
export class CloudAgentRepositoryResponseDto {
  @ApiProperty({ example: 'https://github.com/acme/api' })
  url!: string;
}

/** Where a page stands in the vendor's whole answer. */
export class CloudAgentRepositoryPageMetaDto {
  @ApiProperty({
    type: 'integer',
    description: 'Repositories the vendor reaches, across every page.',
  })
  total!: number;

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', description: 'Rows per page, as asked for.', example: 20 })
  limit!: number;

  @ApiProperty({ type: 'integer', description: 'Pages the whole answer fills at this `limit`.' })
  totalPages!: number;

  @ApiProperty({
    description:
      'The vendor has more repositories than it answered: `total` counts the ones read, and one that is missing may still be reachable.',
  })
  stoppedShort!: boolean;
}

/** One page of the repositories a vendor can reach for the caller, by URL. */
export class CloudAgentRepositoryPageResponseDto extends PaginatedResponseDto(
  CloudAgentRepositoryResponseDto,
  CloudAgentRepositoryPageMetaDto,
) {}
