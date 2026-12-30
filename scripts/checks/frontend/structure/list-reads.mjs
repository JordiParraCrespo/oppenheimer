/**
 * How a client reads a list the workspace grows, checked: the API pages it,
 * and the client asks for a page or a page's worth, never a fixed slice of it.
 *
 *  - `fixed-limit`: a `limit: <number>` sent to the API caps the list at that
 *    number and hides the rest, unless something keeps the list that small or
 *    the read pages on past it. A `// Bounded: <why>` line just above says
 *    which (one pending card, three shown with the rest counted, a cursor loop).
 *  - `browser-paging`: `.slice()` over a page or an offset is a pager drawn in
 *    the browser over a list the API sent whole. The API answers the page and
 *    the total (`.agents/rules/frontend-ui.md`, "A list's query lives in the URL").
 *
 * Why: two pickers sent `{ limit: 100 }` and could not reach the 101st project,
 * and the Analytics sessions table drew a pager over a list the API sent whole
 * and capped at 500. Both looked right with the ten rows a local stack holds.
 *
 * Pure: takes a file's source, answers `{ line, kind, message }` per problem.
 */
import { isCommentLine } from '../../../../.agents/hooks/file-kinds.mjs';
import { FileRule } from '../../../lib/rule-check.mjs';
import { APPS } from './apps.mjs';

const FIXED_LIMIT = /\blimit:\s*\d+\b/;
const BROWSER_PAGING = /\.slice\(\s*[^)]*\b(?:page|offset|pageIndex|pageSize|perPage)\w*\b/i;
/** The note that answers either rule: what keeps the list small, or why this is not paging. */
const NOTE = /\/\/\s*Bounded:\s*(.*)$/;
/** How far above a line its note may sit (a doc comment, a constant's name). */
const NOTE_REACH = 3;

/** The note within reach above `index` (or on its own line), with its reason. */
function noteAbove(lines, index) {
  for (let i = index; i >= Math.max(0, index - NOTE_REACH); i--) {
    const match = NOTE.exec(lines[i]);
    if (match) return match[1].trim();
  }
  return null;
}

export function listReadProblems(source) {
  const lines = source.split('\n');
  const problems = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isCommentLine(line)) continue;
    const kind = FIXED_LIMIT.test(line)
      ? 'fixed-limit'
      : BROWSER_PAGING.test(line)
        ? 'browser-paging'
        : null;
    if (!kind) continue;
    const reason = noteAbove(lines, i);
    if (reason !== null && reason.length >= 12) continue;
    problems.push({
      line: i + 1,
      kind,
      message:
        reason !== null
          ? `\`// Bounded: ${reason}\` names no reason; say what keeps the list small`
          : kind === 'fixed-limit'
            ? 'a fixed `limit` caps the list and hides the rest. Page on past it (a cursor or Load more) or search on the API, or say on a `// Bounded: <why>` line above what keeps it this small'
            : '`.slice()` over a page or an offset pages in the browser a list the API sent whole. Ask the API for the page and its total, or say on a `// Bounded: <why>` line above why this is not paging',
    });
  }
  return problems;
}

/** Every client of the API, and the packages that read for one. */
const CLIENTS = [
  ...['core', 'consumer', 'web', 'mobile'].map((name) => `packages/frontend/${name}/src`),
  ...APPS.flatMap(({ app, folders }) => folders.map((folder) => `${app}/${folder}`)),
  'apps/extension/src',
  'apps/cli/src',
  'apps/mcp/src',
];

export class ListReads extends FileRule {
  files() {
    return CLIENTS.flatMap((folder) => this.tree.sources(folder)).filter(
      ({ path }) => !path.includes('.gen.'),
    );
  }

  *breachesIn({ text }) {
    for (const { line, message } of listReadProblems(text)) yield { line, says: message };
  }
}
