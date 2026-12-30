import { FileRule } from '../../../lib/rule-check.mjs';
import { SLICE_CONTROLLER } from './layout.mjs';

/** A response declared as a bare array: `type: [FooResponseDto]`. */
const RESPONSE_DECORATOR = /@Api(?:Ok)?Response\s*\(/g;
const DECLARES_ARRAY = /\btype:\s*\[|\bisArray:\s*true\b|\btype:\s*['"]array['"]/;
/** What a list route says when it answers a bare array: what keeps the array small. */
const BOUNDED_NOTE = /^\s*\/\/\s*Bounded:\s*(.*)$/;

/** Fewer characters than this name nothing. */
const SHORTEST_REASON = 12;

/** Where in `block` a response decorator declares an array (`type: [X]`, `isArray: true`), or -1. */
function arrayResponseAt(block) {
  for (const match of block.matchAll(RESPONSE_DECORATOR)) {
    let depth = 1;
    let j = match.index + match[0].length;
    while (j < block.length && depth > 0) {
      if (block[j] === '(') depth++;
      else if (block[j] === ')') depth--;
      j++;
    }
    if (DECLARES_ARRAY.test(block.slice(match.index, j))) return match.index;
  }
  return -1;
}

/** Each `@Get` route that answers a bare array, with the reason its note gives if it has a note. */
function* unboundedRoutes(source) {
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*@Get\s*\(/.test(lines[i])) continue;
    // The route's decorators: up to the member above (its closing brace) or the
    // class line, and down to the method they decorate.
    let start = i;
    while (start > 0 && !/^\s{0,2}\}\s*$|^\s*(export\s+)?class\s/.test(lines[start - 1])) start--;
    let end = i;
    while (
      end < lines.length - 1 &&
      !/^\s{0,2}(?:(?:public|async)\s+)*[A-Za-z_]\w*\s*\(/.test(lines[end + 1])
    )
      end++;
    const block = lines.slice(start, end + 1).join('\n');
    const array = arrayResponseAt(block);
    if (array === -1) continue;
    const line = start + 1 + block.slice(0, array).split('\n').length - 1;
    const note = lines
      .slice(start, end + 1)
      .map((text) => BOUNDED_NOTE.exec(text))
      .find(Boolean);
    const reason = note?.[1].trim();
    if (!note || reason.length < SHORTEST_REASON) yield { line, reason };
  }
}

/**
 * A GET that answers a bare array says why it cannot grow. A list the workspace
 * grows is paged by the API (`pageSchema`: a limit and a page or cursor in,
 * `meta.total` out). A bare array is right only when something keeps it small,
 * and the route names it on a `// Bounded: <why>` line among its decorators: a
 * cap enforced on write, a catalog in code, a vendor's own page. Why: the
 * Analytics sessions table drew a pager over a list the API sent whole and
 * capped at 500, so it looked paged and was not, and nothing said so until a
 * person counted the rows.
 */
export class ListRoutes extends FileRule {
  files() {
    return this.tree.moduleFiles.filter(({ path }) => SLICE_CONTROLLER.test(path));
  }

  *breachesIn({ text }) {
    for (const { line, reason } of unboundedRoutes(text)) {
      yield {
        line,
        kind: 'list-route-unbounded',
        says:
          reason === undefined
            ? "a GET answers a bare array. Page it (pageSchema: a limit and a page or cursor in, meta.total out), or name what keeps it small on a `// Bounded: <why>` line among its decorators (a cap enforced on write, a catalog, a vendor's page)"
            : `\`// Bounded: ${reason}\` names no reason; say what keeps the array small`,
      };
    }
  }
}
