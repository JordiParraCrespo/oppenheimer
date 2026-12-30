import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { botResponseSchema } from './bot.response.schema.js';
import { botGroupResponseSchema } from './bot-group.response.schema.js';

/** Where the page is in the list `q` keeps. */
export const botListMetaSchema = z
  .object({
    total: z.number().int().meta({ description: 'Rows `q` keeps, across every page.' }),
    page: z.number().int().meta({ example: 1 }),
    limit: z.number().int().meta({ description: 'Rows per page, as asked for.', example: 50 }),
    totalPages: z.number().int().meta({ description: 'Pages `q` fills at this `limit`.' }),
  })
  .meta({ id: 'BotListMetaDto' });

/** One page of the bots, in the Employees order. */
export const botPageResponseSchema = pageSchema(botResponseSchema, botListMetaSchema).meta({
  id: 'BotPageResponseDto',
});

/** One page of the bot groups, in sidebar order. */
export const botGroupPageResponseSchema = pageSchema(
  botGroupResponseSchema,
  botListMetaSchema,
).meta({ id: 'BotGroupPageResponseDto' });
