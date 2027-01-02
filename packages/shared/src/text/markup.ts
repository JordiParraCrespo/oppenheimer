/**
 * Reading markup somebody else wrote, a web page, a mail or a file in one, in
 * time that grows with its length. A pattern such as `<[^>]+>` looks for its end
 * again from every `<`, so a text of nothing but `<` takes the square of its
 * length, and the process answers nobody meanwhile. What is here looks for an
 * end that is missing once.
 */

/** A stretch of a text, and what goes in its place. */
export interface TextEdit {
  start: number;
  end: number;
  to: string;
}

/**
 * The text up to its last `closer` and with it. A pattern that ends in `closer`
 * finds the same matches here as in the whole text, and always finds its end as
 * long as no earlier part of it runs over the last one: in `<row[^>]*>…</row>`
 * the opening tag can, so it is written `<row[^<>]*>`.
 */
export function throughLast(text: string, closer: string): string {
  const at = text.lastIndexOf(closer);
  return at < 0 ? '' : text.slice(0, at + closer.length);
}

/** `pattern`, which ends in `closer`, replaced where there is still one to find. */
export function replaceThrough(text: string, closer: string, pattern: RegExp, to: string): string {
  const closed = throughLast(text, closer);
  return closed.replace(pattern, to) + text.slice(closed.length);
}

/** Each element with one of these names, from its `<name` to the first `</name>` after it. */
export function elementEdits(html: string, names: readonly string[], to: string): TextEdit[] {
  const edits: TextEdit[] = [];
  const opening = new RegExp(`<(${names.join('|')})\\b`, 'gi');
  const closings = new Map(names.map((name) => [name, new RegExp(`</${name}>`, 'gi')]));
  for (let open = opening.exec(html); open; open = opening.exec(html)) {
    const name = open[1].toLowerCase();
    const closing = closings.get(name);
    if (!closing) continue;
    closing.lastIndex = opening.lastIndex;
    if (!closing.test(html)) {
      // None from here on, so none after a later opening either.
      closings.delete(name);
      continue;
    }
    edits.push({ start: open.index, end: closing.lastIndex, to });
    opening.lastIndex = closing.lastIndex;
  }
  return edits;
}

/** `text` with each edit made; the edits are in order and do not overlap. */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  const pieces: string[] = [];
  let at = 0;
  for (const edit of edits) {
    pieces.push(text.slice(at, edit.start), edit.to);
    at = edit.end;
  }
  pieces.push(text.slice(at));
  return pieces.join('');
}

/** What stands between each `open` and the first `close` after it, in order. */
export function* textsBetween(text: string, open: string, close: string): Generator<string> {
  let from = text.indexOf(open);
  while (from >= 0) {
    const start = from + open.length;
    const end = text.indexOf(close, start);
    if (end < 0) return;
    yield text.slice(start, end);
    from = text.indexOf(open, end + close.length);
  }
}

/** What stands between the first `open` and the `close` after it, or `''`. */
export function firstBetween(text: string, open: string, close: string): string {
  const [first = ''] = textsBetween(text, open, close);
  return first;
}
