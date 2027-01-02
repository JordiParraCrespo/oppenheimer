import { ArgumentInvalidException } from '../exceptions';
import { CursorCodec } from './cursor-codec';
import { isUuidText, type KeysetCursor } from './keyset';

/** Postgres stores none in a text and fails on one it is sent, so no row's key holds it. */
const NUL = '\0';

/** A list's keyset cursor, bound to the scope (a sort, a status) it was issued for. */
export interface KeysetCursorPolicy<S extends string> {
  /** The cursor after `after`, for `scope`: `{ s, k, i }` through {@link CursorCodec}. */
  encode(scope: S, after: KeysetCursor): string;
  /**
   * A cursor back from the client, for the scope it now asks for. Anything
   * this API did not issue (not the codec's, a scope outside `allowed`, an id
   * that is not a uuid, a key with a NUL or one the list's `key` check refuses) is a 400, and so is one issued for another scope: a
   * cursor from one sort compared against another's keys would page through
   * nonsense.
   */
  decode(text: string, scope: S): KeysetCursor;
}

/** What a list's cursor checks beyond its scope and its uuid id. */
export interface KeysetCursorOptions {
  /**
   * Whether a key is one Postgres can cast to the list's order column
   * (`isPrintedTimestamptz` for a list ordered by an instant). A key it
   * refuses is a 400 instead of a cast that fails as a 500. Leave it out for
   * a text key: a NUL, which no stored text holds, is refused for every list.
   */
  key?: (key: string) => boolean;
}

/**
 * The keyset cursor of a list whose rows have uuid ids and whose walk is
 * scoped by one of `allowed` (the sessions list's sort, the Inbox reports'
 * status, `*` for a bot's list read in every status). `label` names that
 * scope in the 400s.
 */
export function keysetCursorOf<S extends string>(
  allowed: readonly S[],
  label: string,
  options: KeysetCursorOptions = {},
): KeysetCursorPolicy<S> {
  const invalid = () =>
    new ArgumentInvalidException(`\`cursor\` is not a cursor this list issued for this ${label}`);
  return {
    encode: (scope, after) => CursorCodec.encode({ s: scope, k: after.key, i: after.id }),
    decode(text, scope) {
      const fields = CursorCodec.decode(text, ['s', 'k', 'i']);
      if (!fields) throw invalid();
      const { s, k, i } = fields;
      if (
        !(allowed as readonly string[]).includes(s) ||
        !isUuidText(i) ||
        k.includes(NUL) ||
        (options.key && !options.key(k))
      ) {
        throw invalid();
      }
      if (s !== scope) {
        throw new ArgumentInvalidException(
          `\`cursor\` was issued for ${label} \`${s}\`; this request asks for ${label} \`${scope}\``,
        );
      }
      return { key: k, id: i };
    },
  };
}

/** The keyset cursor of a list with no scope: one order, no filter that changes it. */
export interface ListCursorPolicy {
  /** The cursor after `after`, bound to this list. */
  encode(after: KeysetCursor): string;
  /** A cursor back from the client: one another list issued, or one this API did not, is a 400. */
  decode(text: string): KeysetCursor;
}

/**
 * The keyset cursor of the list named `list` (the caller's scheduled mail, the
 * facts about them): {@link keysetCursorOf} with the list's name as its only
 * scope, so a cursor one list issued is refused by every other.
 */
export function listCursorOf(list: string, options: KeysetCursorOptions = {}): ListCursorPolicy {
  const cursor = keysetCursorOf([list], 'list', options);
  return {
    encode: (after) => cursor.encode(list, after),
    decode: (text) => cursor.decode(text, list),
  };
}
