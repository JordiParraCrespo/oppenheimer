import { ApiProperty } from '@nestjs/swagger';
import { ListPageResponseDto } from '../../config/list-page.dto';
import { FlagConditionDto } from './feature-flag.response.dto';

export class FlagSegmentResponseDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  description!: string | null;

  @ApiProperty({ type: [FlagConditionDto], description: 'ANDed.' })
  conditions!: FlagConditionDto[];

  @ApiProperty({ type: [String], description: 'Flags whose rules target this segment.' })
  usedBy!: string[];

  @ApiProperty({ nullable: true, type: String })
  updatedBy!: string | null;

  @ApiProperty()
  updatedAt!: Date;
}

/** One page of the flag segments, by key. */
export class FlagSegmentPageResponseDto extends ListPageResponseDto(FlagSegmentResponseDto) {}
