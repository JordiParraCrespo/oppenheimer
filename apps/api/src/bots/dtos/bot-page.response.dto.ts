import {
  botGroupPageResponseSchema,
  botListMetaSchema,
  botPageResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

/** Where the page is in the list `q` keeps. */
export class BotListMetaDto extends createZodDto(botListMetaSchema) {}

/** One page of the bots, in the Employees order. */
export class BotPageResponseDto extends createZodDto(botPageResponseSchema) {}

/** One page of the bot groups, in sidebar order. */
export class BotGroupPageResponseDto extends createZodDto(botGroupPageResponseSchema) {}

/** The meta of a page `page` of `limit` rows out of `total`. */
export function botListMetaOf(total: number, page: number, limit: number): BotListMetaDto {
  return { total, page, limit, totalPages: Math.ceil(total / limit) };
}
