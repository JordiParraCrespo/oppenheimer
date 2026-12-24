/**
 * What Google's answers are read with. Each reader answers its empty value for
 * a shape Google did not promise, so a proxy's HTML page or a changed field
 * reads as saying nothing rather than failing the call that read it.
 */

export function jsonOf(text: string): Record<string, unknown> {
  try {
    return record(JSON.parse(text));
  } catch {
    return {};
  }
}

export function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
