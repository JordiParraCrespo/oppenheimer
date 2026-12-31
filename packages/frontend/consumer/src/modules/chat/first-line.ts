/** The first line of a text that says something, trimmed: why a call failed, on its own line; none for no text. */
export function firstLine(text: string | null): string | null {
  const line = text
    ?.split('\n')
    .map((part) => part.trim())
    .find(Boolean);
  return line ?? null;
}
