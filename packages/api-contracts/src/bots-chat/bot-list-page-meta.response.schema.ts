import { z } from 'zod';

/** Where one page of a bot's approvals or follow-ups stands in the walk. */
export const botListPageMetaSchema = z
  .object({
    limit: z.number().meta({ description: 'Rows per page, as asked for.', example: 50 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, with the same `status`, for the page after this one. Null on the last page.',
    }),
  })
  .meta({ id: 'BotListPageMetaDto' });
