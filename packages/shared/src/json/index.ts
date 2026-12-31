/**
 * What JSON from outside is read with: a vendor's answer, a webhook, a stored
 * payload. Each reader answers its empty value for a shape nobody promised, so
 * a proxy's HTML page or a changed field reads as saying nothing, and the call
 * that read it does not fail.
 */

/** The fields of an object; none for a list, a word or nothing at all. */
export function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The items of a list; none for anything else. */
export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A text with something in it; null for an empty one and for anything else. */
export function textOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The fields of the object that `text` holds as JSON; none when it holds no JSON, or no object. */
export function parsedRecordOf(text: string): Record<string, unknown> {
  try {
    return recordOf(JSON.parse(text));
  } catch {
    return {};
  }
}

/** A stored or received word when it is one of `values`; null for a word this build does not know. */
export function oneOf<T extends string>(values: readonly T[], value: unknown): T | null {
  return values.find((known) => known === value) ?? null;
}
