// What a session was told already, and what is new in a report: `arch-check.mjs` looks at the same
// work at the end of every turn, and says each failure once by this.
//
// Cases are in `.agents/hooks/already-told.test.mjs`.

import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Enough of the practices' report to work from; the rest is a command away. */
const MOST_LINES = 30;
/** What differs in reports of one failure: a line's number, a count, turbo's id, time and scope. */
const VARIES = /\b[0-9a-f]{16}\b|(Time|Packages in scope):.*|\d+( problems?)?/g;

/** The file that keeps what a session was told, outside the checkout. */
export function memoryOf({ session_id }) {
  const name = `oppenheimer-arch-check-${session_id}`.replace(/[^A-Za-z0-9_-]/g, '');
  return join(tmpdir(), name);
}

/** By check, the lines that a session was told, and the key of the state it last failed on. */
export function toldIn(memory) {
  try {
    return JSON.parse(readFileSync(memory, 'utf8'));
  } catch {
    return {};
  }
}

export function keepTold(memory, told) {
  writeFileSync(memory, JSON.stringify(told), { mode: 0o600 });
}

/**
 * What `report` has that `said` does not have, or has less often. A line counts with the one that
 * it is indented under, such as the file that it is in. `unsaid` are these pairs, to be noted.
 * `news` are the lines, each below all those that it is indented under.
 */
export function newsIn(report, said) {
  const lines = report.split('\n').filter((line) => line.trim());
  const left = [...said];
  const unsaid = [];
  const shown = new Set();
  const above = [];
  for (const [at, line] of lines.entries()) {
    const indent = line.search(/\S/);
    while (above.length > 0 && lines[above.at(-1)].search(/\S/) >= indent) above.pop();
    const pair = [lines[above.at(-1)], line].join('\n').replace(VARIES, '');
    above.push(at);
    const known = left.indexOf(pair);
    if (known !== -1) left.splice(known, 1);
    else {
      unsaid.push(pair);
      for (const own of above) shown.add(own);
    }
  }
  return { unsaid, news: lines.filter((_, at) => shown.has(at)) };
}

/** A report. Of a long one the first lines of what is `news` in it, and how to read the rest. */
export function capped(report, news, command) {
  const { length } = report.split('\n');
  if (length <= MOST_LINES) return report;
  const shown = news.slice(0, MOST_LINES);
  return `${shown.join('\n')}\n… and ${length - shown.length} more lines. All of them: ${command}`;
}

/**
 * dependency-cruiser's long report has the comment of a rule below each line that breaks it. This
 * leaves it below the first of them.
 */
export function withEachCommentOnce(report) {
  const lines = report.split('\n').filter((line) => line.trim());
  const isAgain = (line, at) => /^ {4}\S/.test(line) && lines.indexOf(line) < at;
  return lines.filter((line, at) => !isAgain(line, at)).join('\n');
}
