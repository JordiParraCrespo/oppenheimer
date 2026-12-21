import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { BotResponseDto } from './bot.response.dto';
import { BotGroupResponseDto } from './bot-group.response.dto';

/** Where the page is in the list `q` keeps. */
export class BotListMetaDto {
  @ApiProperty({ type: 'integer', description: 'Rows `q` keeps, across every page.' })
  total!: number;

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', description: 'Rows per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({ type: 'integer', description: 'Pages `q` fills at this `limit`.' })
  totalPages!: number;
}

/** One page of the bots, in the Employees order. */
export class BotPageResponseDto extends PaginatedResponseDto(BotResponseDto, BotListMetaDto) {}

/** One page of the bot groups, in sidebar order. */
export class BotGroupPageResponseDto extends PaginatedResponseDto(
  BotGroupResponseDto,
  BotListMetaDto,
) {}

/** The meta of a page `page` of `limit` rows out of `total`. */
export function botListMetaOf(total: number, page: number, limit: number): BotListMetaDto {
  return { total, page, limit, totalPages: Math.ceil(total / limit) };
}
