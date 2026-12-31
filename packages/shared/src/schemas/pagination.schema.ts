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

/** Rows on a list page when a reader names no `limit`. */
export const LIST_PAGE_DEFAULT = 50;

/**
 * The longest `cursor` a list takes. A cursor carries the last row's sort key,
 * and a key that is a name in a script of four-byte characters is far longer
 * than one that is an instant.
 */
export const LIST_CURSOR_MAX = 2048;

/** The longest `cursor` of the lists that keep theirs shorter than {@link LIST_CURSOR_MAX}. */
export const SHORT_LIST_CURSOR_MAX = 512;

/** What a keyset list is asked for: how many rows, and the previous page's `meta.nextCursor`. */
export const listPageSchema = z.object({
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .default(LIST_PAGE_DEFAULT),
  cursor: z.string().min(1).max(LIST_CURSOR_MAX).optional(),
});

export type ListPageDto = z.infer<typeof listPageSchema>;
