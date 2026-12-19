import { ArgumentInvalidException } from '../exceptions';
import { CursorCodec } from './cursor-codec';
import type { KeysetCursor } from './keyset';

/** What a keyset cursor accepts as a row id, before Postgres casts it. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A list's keyset cursor, bound to the scope (a sort, a status) it was issued for. */
export interface KeysetCursorPolicy<S extends string> {
  /** The cursor after `after`, for `scope`: `{ s, k, i }` through {@link CursorCodec}. */
  encode(scope: S, after: KeysetCursor): string;
  /**
   * A cursor back from the client, for the scope it now asks for. Anything
   * this API did not issue (not the codec's, a scope outside `allowed`, an id
   * that is not a uuid) is a 400, and so is one issued for another scope: a
   * cursor from one sort compared against another's keys would page through
   * nonsense.
   */
  decode(text: string, scope: S): KeysetCursor;
}

/**
 * The keyset cursor of a list whose rows have uuid ids and whose walk is
 * scoped by one of `allowed` (the sessions list's sort, the Inbox reports'
 * status). `label` names that scope in the 400s.
 */
export function keysetCursorOf<S extends string>(
  allowed: readonly S[],
  label: string,
): KeysetCursorPolicy<S> {
  const invalid = () =>
    new ArgumentInvalidException(`\`cursor\` is not a cursor this list issued for this ${label}`);
  return {
    encode: (scope, after) => CursorCodec.encode({ s: scope, k: after.key, i: after.id }),
    decode(text, scope) {
      const fields = CursorCodec.decode(text, ['s', 'k', 'i']);
      if (!fields) throw invalid();
      const { s, k, i } = fields;
      if (!(allowed as readonly string[]).includes(s) || !UUID_PATTERN.test(i)) throw invalid();
      if (s !== scope) {
        throw new ArgumentInvalidException(
          `\`cursor\` was issued for ${label} \`${s}\`; this request asks for ${label} \`${scope}\``,
        );
      }
      return { key: k, id: i };
    },
  };
}
