import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
  type ListCursorPolicy,
} from '@oppenheimer/backend-ddd';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

/** One page of a list walked by key, and how many rows the whole list holds. */
export interface ListPage<T> extends KeysetPage<T> {
  total: number;
}

/** Which page: at most `limit` rows, after the cursor's row when there is one. */
export interface ListPageRequest {
  limit: number;
  after?: KeysetCursor;
}

/** What a query carries of the request's page, the cursor still as the client sent it. */
export interface ListPageParams {
  limit: number;
  cursor?: string;
}

/** The page a query asks for. A cursor `policy` did not issue is a 400 here, before any read. */
export function listPageRequestOf(
  { limit, cursor }: ListPageParams,
  policy: Pick<ListCursorPolicy, 'decode'>,
): ListPageRequest {
  return { limit, after: cursor ? policy.decode(cursor) : undefined };
}

/** The order of a list by an instant of its rows, a uuid breaking ties. */
export function byInstant(
  alias: string,
  direction: KeysetOrder['direction'],
  column = 'createdAt',
): KeysetOrder {
  return {
    key: `"${alias}"."${column}"`,
    keyType: 'timestamptz',
    id: `"${alias}"."id"`,
    idType: 'uuid',
    direction,
  };
}

/**
 * One page of `query`'s rows in `order`, with how many rows `query` holds in
 * all. `query` carries the list's whole predicate, scope included, and no
 * order: the total is counted from it before the cursor cuts it. It may join
 * a row at most once, or a page would hold fewer rows than it read.
 *
 * A list that fits its first page is one statement: its rows are the total.
 */
export async function readListPage<Row extends ObjectLiteral, Item>(
  query: SelectQueryBuilder<Row>,
  order: KeysetOrder,
  { limit, after }: ListPageRequest,
  toItem: (record: Row, raw: Readonly<Record<string, unknown>>) => Item,
): Promise<ListPage<Item>> {
  const page = query.clone();
  if (after) {
    const predicate = keysetAfter(order, after);
    page.andWhere(predicate.sql, predicate.params);
  }
  const { entities, raw } = await page
    .addSelect(`(${order.key})::text`, 'sortKey')
    .addSelect(`(${order.id})::text`, 'sortId')
    .orderBy(order.key, order.direction)
    .addOrderBy(order.id, order.direction)
    // One more than asked for, so "is there another page" needs no count.
    .limit(limit + 1)
    .getRawAndEntities<Record<string, unknown>>();
  const read = keysetPage(
    entities.map((record, index) => ({ record, raw: raw[index] ?? {} })),
    limit,
    (row) => ({ key: String(row.raw.sortKey), id: String(row.raw.sortId) }),
  );
  return {
    items: read.items.map((row) => toItem(row.record, row.raw)),
    next: read.next,
    total: after || read.next ? await query.getCount() : read.items.length,
  };
}
