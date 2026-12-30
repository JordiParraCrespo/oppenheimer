/**
 * The loose readers every module that takes a transcript line apart uses: the
 * shape is the CLI's and moves with its versions, so a value that is not what
 * was expected reads as none, never an error.
 */

/** An object off the wire, whose fields are read one by one. */
export type Loose = Record<string, unknown>;

/** The value as an object, or none for anything else. */
export function record(value: unknown): Loose | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Loose)
    : null;
}

/** The value as text with something in it, or none. */
export function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** The value as a date, or none for text that is not one. */
export function date(value: unknown): Date | null {
  const s = text(value);
  if (!s) return null;
  const at = new Date(s);
  return Number.isNaN(at.getTime()) ? null : at;
}
