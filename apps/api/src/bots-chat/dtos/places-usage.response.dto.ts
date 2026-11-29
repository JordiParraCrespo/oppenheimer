import { ApiProperty } from '@nestjs/swagger';
import { PLACES_SKUS, type PlacesSku } from '@oppenheimer/shared';

export class PlacesSkuUsageResponseDto {
  @ApiProperty({
    enum: PLACES_SKUS,
    description:
      'What Google bills the call as: a search (Text Search Pro), a place without hours (Place Details Pro), a place with hours (Place Details Enterprise).',
  })
  sku!: PlacesSku;

  @ApiProperty({ description: 'Calls made this month.' })
  used!: number;

  @ApiProperty({ description: 'Calls free a month: the most Oppenheimer makes.' })
  free!: number;
}

export class PlacesUsageResponseDto {
  @ApiProperty({ example: '2026-11', description: 'The billing month, on Pacific time.' })
  month!: string;

  @ApiProperty({ format: 'date-time', description: "When the next month's free calls start." })
  resetsAt!: string;

  @ApiProperty({ type: [PlacesSkuUsageResponseDto] })
  skus!: PlacesSkuUsageResponseDto[];
}
