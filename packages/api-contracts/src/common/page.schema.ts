import { z } from 'zod';

/** `{ data, meta }`: the one shape every paged list answers in. */
export function pageSchema<Item extends z.ZodType, Meta extends z.ZodType>(item: Item, meta: Meta) {
  return z.object({ data: z.array(item), meta });
}

/** Where a walk down a list stands. */
export const listPageMetaSchema = z
  .object({
    limit: z.number().int().meta({ description: 'Rows per page, as asked for.', example: 50 }),
    nextCursor: z.string().nullable().meta({
      description: 'Send it back as `cursor` for the rows after this page. Null on the last page.',
    }),
    total: z.number().int().meta({
      description: 'Rows the whole list holds now, on every page alike.',
      example: 12,
    }),
  })
  .meta({ id: 'ListPageMetaDto' });
