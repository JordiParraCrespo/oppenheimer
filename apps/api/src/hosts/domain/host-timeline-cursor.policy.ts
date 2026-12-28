import type { TimelineCursor } from './inventory/host-metadata.types';

/**
 * `next` on the wire: opaque base64url of `<occurredAt ISO>|<id>`, so the
 * cursor's shape can change without a client noticing. The id rides along
 * because entries share an instant: the walk orders by both, newest first.
 *
 * This is the `|`-joined form `CursorCodec.decode` still reads, and a client
 * may hold one: change the bytes only with a decode that keeps reading these.
 */
export function encodeTimelineCursor(cursor: TimelineCursor | null): string | null {
  if (!cursor) return null;
  return Buffer.from(`${cursor.occurredAt.toISOString()}|${cursor.id}`).toString('base64url');
}

/**
 * A cursor this API minted, or null for anything else: a bad cursor is the
 * first page, not a 400. The id stays the text `pg` printed for the `bigint`,
 * never a `Number`, which would round one past 2^53.
 */
export function decodeTimelineCursor(raw: string | undefined): TimelineCursor | null {
  if (!raw) return null;
  const [at, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  const occurredAt = new Date(at ?? '');
  if (Number.isNaN(occurredAt.getTime()) || !/^\d{1,19}$/.test(id ?? '')) return null;
  return { occurredAt, id: id as string };
}
