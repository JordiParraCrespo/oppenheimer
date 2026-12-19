/**
 * Keyset ("seek") paging: a list ordered on a unique `(key, id)` resumes after
 * the last row it returned with one row comparison, so a page costs the same
 * however deep it is and a row written between two pages is neither skipped
 * nor read twice.
 *
 * The key travels as the text Postgres printed for it, cast back in the
 * comparison: a `timestamptz` keeps microseconds and a JavaScript `Date` only
 * milliseconds, so a key that went through a `Date` would skip the rows that
 * share its millisecond.
 *
 * ```ts
 * const order: KeysetOrder = {
 *   key: '"session"."createdAt"',
 *   keyType: 'timestamptz',
 *   id: '"session"."id"',
 *   idType: 'uuid',
 *   direction: 'DESC',
 * };
 * if (cursor) {
 *   const after = keysetAfter(order, cursor);
 *   query.andWhere(after.sql, after.params);
 * }
 * query.addSelect(`(${order.key})::text`, 'sortKey');
 * const rows = await query.orderBy(order.key, 'DESC').addOrderBy(order.id, 'DESC')
 *   .limit(limit + 1).getRawAndEntities();
 * const page = keysetPage(rowsOf(rows), limit, (row) => ({ key: row.sortKey, id: row.id }));
 * ```
 */

/** Where the next page starts: the last row's sort key, as Postgres printed it, and its id. */
export interface KeysetCursor {
  key: string;
  id: string;
}

/** One page, and the cursor for the one after it; `next` is null on the last page. */
export interface KeysetPage<T> {
  items: T[];
  next: KeysetCursor | null;
}

/** A list's order on `(key, id)`, both in one direction. */
export interface KeysetOrder {
  /** The sort key's SQL expression. */
  key: string;
  /** The type the key's printed text casts back to (`timestamptz`, `text`, `bigint`). */
  keyType: string;
  /** The tiebreaker's SQL expression: unique, so `(key, id)` is. */
  id: string;
  /** The tiebreaker's type (`uuid`, `bigint`). */
  idType: string;
  direction: 'ASC' | 'DESC';
}

/**
 * The predicate that keeps only the rows after `cursor` in `order`, with its
 * named parameters (`:<param>Key`, `:<param>Id`) for a TypeORM query builder.
 */
export function keysetAfter(
  order: KeysetOrder,
  cursor: KeysetCursor,
  param = 'cursor',
): { sql: string; params: Record<string, string> } {
  const comparison = order.direction === 'DESC' ? '<' : '>';
  return {
    sql: `(${order.key}, ${order.id}) ${comparison} (CAST(:${param}Key AS ${order.keyType}), CAST(:${param}Id AS ${order.idType}))`,
    params: { [`${param}Key`]: cursor.key, [`${param}Id`]: cursor.id },
  };
}

/**
 * A page from rows read with `LIMIT limit + 1`: the first `limit` of them, and
 * a cursor after the last one only when the extra row says there is more, so
 * "is there another page" costs no count.
 */
export function keysetPage<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => KeysetCursor,
): KeysetPage<T> {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, next: rows.length > limit && last ? cursorOf(last) : null };
}

/** A `timestamptz` as Postgres prints it (`2026-11-01 10:00:00.123456+00`, an offset to the minute at most). */
const PRINTED_TIMESTAMPTZ =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?[+-](\d{2})(?::(\d{2}))?$/;

/** What a uuid key reads as before Postgres casts it. */
const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a cursor's key is a `timestamptz` as Postgres printed it and a real
 * instant, so `CAST(... AS timestamptz)` cannot fail: a cursor forged with
 * the 31st of February or hour 25 is refused here, as a 400, instead of
 * reaching Postgres and coming back a 500.
 */
export function isPrintedTimestamptz(text: string): boolean {
  const parts = PRINTED_TIMESTAMPTZ.exec(text);
  if (!parts) return false;
  const [year, month, day, hour, minute, second, offsetHours, offsetMinutes] = parts
    .slice(1)
    .map((part) => Number(part ?? '0'));
  const date = new Date(0);
  // `Date.UTC` reads years below 100 as 19xx; setting the full year does not.
  date.setUTCFullYear(year, month - 1, day);
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day &&
    hour < 24 &&
    minute < 60 &&
    second < 60 &&
    offsetHours < 16 &&
    offsetMinutes < 60
  );
}

/** Whether a cursor's id is a uuid, so `CAST(... AS uuid)` cannot fail. */
export function isUuidText(text: string): boolean {
  return UUID_TEXT.test(text);
}
