import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';

export class MilestoneResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty({ example: 'Ship XRP Mobile 2.0 to TestFlight' })
  name!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    example: '2026-10-01',
    description: 'The day it starts; on or before `targetDate` when both are set.',
  })
  startDate!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    example: '2026-11-01',
    description: 'The day it ends.',
  })
  targetDate!: string | null;

  @ApiProperty({ description: 'Its tasks that are Done.' })
  doneCount!: number;

  @ApiProperty({ description: 'All its tasks.' })
  totalCount!: number;

  @ApiProperty({
    description:
      'Goes up on every write. Send it back as `expectedVersion` to write only if nobody else has.',
    example: 3,
  })
  version!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class MilestonePageMetaDto {
  @ApiProperty({ type: 'integer', description: 'How many milestones match the filters in all.' })
  total!: number;

  @ApiProperty({ type: 'integer', description: 'Milestones per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor`, with the same filters, for the page after this one. Null on the last page.',
  })
  nextCursor!: string | null;
}

/** One page of the milestones, oldest first. */
export class MilestonePageResponseDto extends PaginatedResponseDto(
  MilestoneResponseDto,
  MilestonePageMetaDto,
) {}
