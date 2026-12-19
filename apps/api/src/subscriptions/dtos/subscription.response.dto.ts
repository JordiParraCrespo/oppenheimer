import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** A paid plan as Analytics reads it; its renewals are the console's to count from `startedOn`. */
export class SubscriptionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Claude Max' })
  name!: string;

  @ApiProperty({ description: 'The price a cycle, in minor units of `currency`.', example: 20000 })
  priceCents!: number;

  @ApiProperty({ description: 'ISO 4217, upper case.', example: 'USD' })
  currency!: string;

  @ApiProperty({ enum: ['monthly', 'yearly'] })
  cycle!: 'monthly' | 'yearly';

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-06-13',
    description: 'The first charge; each renewal falls on its day of the month.',
  })
  startedOn!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'date',
    description: 'A cancelled plan’s last day; no renewal falls on or after it.',
  })
  endsOn!: string | null;
}
