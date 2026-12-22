import { z } from 'zod';
import { PAGINATION } from '../constants/index.js';

export const paginationSchema = z.object({
  page: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PAGINATION.MAX_PAGE)
    .default(PAGINATION.DEFAULT_PAGE),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .default(PAGINATION.DEFAULT_LIMIT),
});

export type PaginationDto = z.infer<typeof paginationSchema>;
