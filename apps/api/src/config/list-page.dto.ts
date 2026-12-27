import { applyDecorators, type Type } from '@nestjs/common';
import { ApiProperty, ApiQuery } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import type { KeysetCursor } from '@oppenheimer/backend-ddd';
import { LIST_PAGE_DEFAULT, listPageSchema, PAGINATION } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';
import type { ListPage } from './list-page';

/** The query of a list whose only parameters are the page's. */
export class ListPageRequestDto extends createZodDto(listPageSchema) {}

/** The page's query parameters, as Swagger shows them. */
export function ApiListPageQuery() {
  return applyDecorators(
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      description: `Rows per page: ${LIST_PAGE_DEFAULT} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
    }),
    ApiQuery({
      name: 'cursor',
      required: false,
      type: String,
      description:
        'The previous page’s `meta.nextCursor`, for the same filters; without it, the first page.',
    }),
  );
}

/** Where a walk down a list stands. */
export class ListPageMetaDto {
  @ApiProperty({ type: 'integer', description: 'Rows per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Send it back as `cursor` for the rows after this page. Null on the last page.',
  })
  nextCursor!: string | null;

  @ApiProperty({
    type: 'integer',
    description: 'Rows the whole list holds now, on every page alike.',
    example: 12,
  })
  total!: number;
}

/** `{ data, meta }` of a list walked by key, as the base of the module's own page DTO. */
export function ListPageResponseDto<Item>(item: Type<Item>) {
  return PaginatedResponseDto(item, ListPageMetaDto);
}

/** A page as the wire answers it, each row through the module's own `toItem`. */
export function toListPageResponse<Row, Item>(
  page: ListPage<Row>,
  limit: number,
  encode: (after: KeysetCursor) => string,
  toItem: (row: Row) => Item,
): { data: Item[]; meta: ListPageMetaDto } {
  return {
    data: page.items.map((row) => toItem(row)),
    meta: { limit, nextCursor: page.next ? encode(page.next) : null, total: page.total },
  };
}
