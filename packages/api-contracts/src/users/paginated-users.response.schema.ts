import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { userResponseSchema } from './user.response.schema.js';

/** Where the caller is in the result set. */
export const paginationMetaSchema = z
  .object({
    total: z
      .number()
      .meta({ description: 'Total matching records, across all pages.', example: 42 }),
    page: z.number().meta({ description: '1-based page number.', example: 1 }),
    limit: z.number().meta({ description: 'Records per page.', example: 20 }),
    totalPages: z.number().meta({ example: 3 }),
  })
  .meta({ id: 'PaginationMetaDto' });

export const paginatedUsersResponseSchema = pageSchema(
  userResponseSchema,
  paginationMetaSchema,
).meta({ id: 'PaginatedUsersResponseDto' });
