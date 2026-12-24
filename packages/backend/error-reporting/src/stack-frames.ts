/** A frame as V8 prints one: indented, `at`, and where the code is. */
const FRAME_LINE = /^\s+at \S/;

/** A line and a column as a frame writes them. */
const POSITION = /:(\d+):(\d+)/g;

/**
 * The frames a stack ends with, one a line, and nothing above them. A stack
 * opens with the error's message, and the SDK's parser reads a frame out of
 * any line of it with "at " in it, then attaches the source of the file that
 * line names. One that ends in other text answers no frames.
 */
export function framesOnly(stack: string): string {
  const lines = stack.trimEnd().split('\n');
  let first = lines.length;
  while (first > 0 && FRAME_LINE.test(lines[first - 1] ?? '')) first -= 1;
  return lines.slice(first).join('\n');
}

/**
 * Every `line:column` that the message of `error`, or of an error under it,
 * quotes. A message that ends with a pasted stack runs into the error's own
 * frames, and its positions are what tells the two apart.
 */
export function positionsQuotedBy(error: unknown): ReadonlySet<string> {
  const positions = new Set<string>();
  const seen = new Set<unknown>();
  const pending = [error];
  while (pending.length > 0) {
    const next = pending.pop();
    if (!(next instanceof Error) || seen.has(next)) continue;
    seen.add(next);
    for (const [, line, column] of String(next.message).matchAll(POSITION)) {
      positions.add(positionOf(Number(line), Number(column)));
    }
    pending.push(next.cause);
    if (next instanceof AggregateError) pending.push(...next.errors);
  }
  return positions;
}

export function positionOf(line: number, column: number): string {
  return `${line}:${column}`;
}
