/**
 * A frame as V8 prints one: indented, `at`, and where the code is. Never one with
 * `(error: …)`, which the SDK rewrites before it reads the position.
 */
const FRAME_LINE = /^\s+at (?!.*\(error: )\S/;

/** A line and a column as a frame writes them, each pair of a longer run (`:5:3:4`) included. */
const POSITION = /(?=:(\d+):(\d+))/g;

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
 * Every `line:column` the texts quote. A message that ends with a pasted stack
 * runs into the error's own frames, and its positions tell the two apart. What
 * they cannot tell is a message reworded after its stack was made, when the old
 * one ended with a frame: nothing holds the old text but the stack itself.
 */
export function positionsQuotedBy(texts: readonly string[]): ReadonlySet<string> {
  const positions = new Set<string>();
  for (const text of texts) {
    for (const [, line, column] of text.matchAll(POSITION)) {
      positions.add(positionOf(Number(line), Number(column)));
    }
  }
  return positions;
}

export function positionOf(line: number, column: number): string {
  return `${line}:${column}`;
}
