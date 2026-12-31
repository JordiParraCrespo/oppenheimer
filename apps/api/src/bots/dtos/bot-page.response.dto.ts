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
