/**
 * `@oppenheimer/backend-ddd/paging`: the keyset cursor as a client holds it,
 * for a domain's cursor policy: its text, its scope and the 400s of a cursor
 * the list did not issue. It loads nothing but Node's own modules. The SQL
 * that resumes after a cursor and the page read with it are an adapter's, in
 * `./persistence`, which also exports every name here as the same binding.
 */
export { CursorCodec } from './paging/cursor-codec';
export { isPrintedTimestamptz, type KeysetCursor } from './paging/keyset';
export {
  type KeysetCursorOptions,
  type KeysetCursorPolicy,
  keysetCursorOf,
  type ListCursorPolicy,
  listCursorOf,
} from './paging/keyset-cursor';
