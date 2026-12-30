/**
 * Which code a comment or a description is about, told by how far its lines are
 * indented: one way for TypeScript and Go, and quicker than parsing either.
 *
 * A block counts its lines from 1 and `lines` counts from 0, so the number of a
 * comment's last line is also the place of the first line under it.
 */
import { isCommentLine } from '../../../.agents/hooks/file-kinds.mjs';

const isBlank = (line) => line === undefined || line.trim() === '';
const indentOf = (line) => line.length - line.trimStart().length;
const isDecorator = (line) => line?.trim().startsWith('@');
const closesSomething = (line) => /^\s*[)\]}]/.test(line);

/**
 * The code a block is about, as `{ start, declaration, end }`: the places of its
 * first line, of the first one past the decorators, and of its last. Null for a
 * block that stands alone.
 */
export function codeAbout(lines, { kind, isDoc, isTrailing, lines: said }) {
  if (isTrailing) return codeAt(lines, said[0].line - 1);
  if (kind === 'description') return codeAt(lines, openingOver(lines, said[0].line - 1));
  const start = said.at(-1).line;
  if (isBlank(lines[start])) return null;
  const code = codeAt(lines, start);
  return isDoc ? code : { ...code, end: endOfParagraph(lines, code) };
}

/** The code that starts on a line, and past the decorators there what they stand over. */
export function codeAt(lines, start) {
  let declaration = start;
  let end = endOf(lines, start);
  while (isDecorator(lines[declaration]) && !isBlank(lines[end + 1])) {
    declaration = end + 1;
    end = endOf(lines, declaration);
  }
  return { start, declaration, end };
}

/** Its lines, trimmed, without the blank ones and the comments. */
export const textOf = (lines, { start, end }) =>
  lines
    .slice(start, end + 1)
    .filter((line) => !isBlank(line) && !isCommentLine(line))
    .map((line) => line.trim());

/** The last line of what starts at `start`: all that is further in, and what closes it. */
function endOf(lines, start) {
  const indent = indentOf(lines[start]);
  let end = start;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (isBlank(lines[i])) continue;
    const isInside = indentOf(lines[i]) > indent;
    const isItsEnd = indentOf(lines[i]) === indent && closesSomething(lines[i]);
    if (!isInside && !isItsEnd) break;
    end = i;
  }
  return end;
}

/** A comment inside a function is over the statements up to a blank line or the next comment. */
function endOfParagraph(lines, { start, end }) {
  const goesOn = (line) =>
    !isBlank(line) && !isCommentLine(line) && indentOf(line) === indentOf(lines[start]);
  let last = end;
  while (goesOn(lines[last + 1])) last = endOf(lines, last + 1);
  return last;
}

/** The line that opens the object, the call or the decorator a description stands in. */
function openingOver(lines, place) {
  const indent = indentOf(lines[place]);
  const isWithin = (line) => isBlank(line) || (indentOf(line) >= indent && !isDecorator(line));
  let start = place;
  while (start > 0 && isWithin(lines[start])) start -= 1;
  return start;
}
