import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** What every Analytics answer opens with: the range it read, where, and its days. */
export class AnalyticsRangeResponseDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty()
  timeZone!: string;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'uuid' })
  projectId!: string | null;

  @ApiProperty({
    type: [String],
    description: 'Every day of the range, `YYYY-MM-DD`; every `…ByDay` follows it.',
  })
  days!: string[];
}
