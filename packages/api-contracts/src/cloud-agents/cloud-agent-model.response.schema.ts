import { z } from 'zod';
import { pageSchema } from '../common/index.js';

/** A model a vendor offers the caller's cloud agents, besides its own default. */
export const cloudAgentModelResponseSchema = z
  .object({
    id: z.string().meta({ example: 'grok-4.7' }),
    label: z.string().meta({ example: 'Grok 4.7' }),
  })
  .meta({ id: 'CloudAgentModelResponseDto' });

/** A repository the vendor can reach for the caller. */
export const cloudAgentRepositoryResponseSchema = z
  .object({
    url: z.string().meta({ example: 'https://github.com/acme/api' }),
  })
  .meta({ id: 'CloudAgentRepositoryResponseDto' });

/** Where a page stands in the vendor's whole answer. */
export const cloudAgentRepositoryPageMetaSchema = z
  .object({
    total: z
      .number()
      .int()
      .meta({ description: 'Repositories the vendor reaches, across every page.' }),
    page: z.number().int().meta({ example: 1 }),
    limit: z.number().int().meta({ description: 'Rows per page, as asked for.', example: 20 }),
    totalPages: z
      .number()
      .int()
      .meta({ description: 'Pages the whole answer fills at this `limit`.' }),
    stoppedShort: z.boolean().meta({
      description:
        'The vendor has more repositories than it answered: `total` counts the ones read, and one that is missing may still be reachable.',
    }),
  })
  .meta({ id: 'CloudAgentRepositoryPageMetaDto' });

/** One page of the repositories a vendor can reach for the caller, by URL. */
export const cloudAgentRepositoryPageResponseSchema = pageSchema(
  cloudAgentRepositoryResponseSchema,
  cloudAgentRepositoryPageMetaSchema,
).meta({ id: 'CloudAgentRepositoryPageResponseDto' });
