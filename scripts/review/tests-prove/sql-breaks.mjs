/**
 * The conditions of a SQL statement that could be left out. A condition becomes
 * `(condition OR TRUE)`: it filters nothing and still names its parameters, so
 * Postgres refuses neither their number nor their types.
 */
import { shortened } from '../../practices/support/text.mjs';

const STATEMENT =
  /\b(SELECT|UPDATE|DELETE|INSERT)\b[\s\S]*\b(FROM|SET|INTO|WHERE)\b|^\s*(WHERE|AND|OR)\s/;
const OPENS = /^(WHERE|AND|OR|ON|HAVING)$/i;
const CLOSES =
  /^(GROUP|ORDER|LIMIT|RETURNING|UNION|FOR|WINDOW|LEFT|RIGHT|INNER|JOIN|CROSS|THEN|END|SET|SELECT|FROM|WHEN|ELSE|OFFSET)$/i;
const COMPARES = /[=<>]|\b(IN|IS|LIKE|ILIKE|ANY|EXISTS|BETWEEN)\b/i;
/** `s."organizationId" = t."organizationId"` beside a join on ids, which are unique anyway. */
const JOINS_ONE_TENANT = /^\w+\."(\w+)"\s*=\s*\w+\."\1"$/;
const TOKEN = /'(?:[^']|'')*'|"[^"]*"|\$\{(?:[^{}]|\{[^{}]*\})*\}|--[^\n]*|[A-Za-z_][\w]*|[()]|\S/g;

/** What a report quotes of a condition, in characters. */
const LONGEST_CONDITION = 70;

/**
 * @param text what is between the quotes of a string or a template
 * @returns {Array<{ start: number, end: number, with: string, what: string }>}
 */
export function sqlBreaks(text) {
  if (!STATEMENT.test(text)) return [];
  return [...conditionsOf(text), ...coalescesOf(text)];
}

function conditionsOf(text) {
  const found = [];
  const open = [];
  let betweens = 0;
  const close = (end) => {
    const condition = open.at(-1);
    if (condition?.start === undefined) return;
    const written = text.slice(condition.start, end).trimEnd();
    condition.start = undefined;
    if (!COMPARES.test(written) || JOINS_ONE_TENANT.test(written)) return;
    if (isImplied(written, text)) return;
    const start = text.lastIndexOf(written, end);
    found.push({
      start,
      end: start + written.length,
      with: `(${written} OR TRUE)`,
      what: `dropped the SQL condition \`${shortened(written, LONGEST_CONDITION)}\``,
    });
  };
  open.push({});
  for (const { 0: token, index } of text.matchAll(TOKEN)) {
    if (token === '(') open.push({});
    else if (token === ')') {
      close(index);
      if (open.length > 1) open.pop();
    } else if (/^BETWEEN$/i.test(token)) betweens += 1;
    else if (/^AND$/i.test(token) && betweens > 0) betweens -= 1;
    else if (OPENS.test(token)) {
      close(index);
      open.at(-1).start = index + token.length;
      while (/\s/.test(text[open.at(-1).start])) open.at(-1).start += 1;
    } else if (CLOSES.test(token)) close(index);
  }
  close(text.length);
  return found;
}

/** `"at" IS NOT NULL` beside `"at" > $1`, which no NULL passes either. */
function isImplied(written, text) {
  const column = /^(\S+)\s+IS\s+NOT\s+NULL$/i.exec(written)?.[1];
  if (!column) return false;
  const mentions = text.split(column).slice(1);
  return mentions.some((after) => /^\s*([=<>]|BETWEEN\b|IN\b)/i.test(after));
}

/** `COALESCE("seenAt", $3)`: what the first writer left is kept. */
function coalescesOf(text) {
  return [...text.matchAll(/COALESCE\(\s*([^(),]+),\s*([^(),]+)\)/gi)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    with: match[2].trim(),
    what: `\`${match[0]}\` became \`${match[2].trim()}\``,
  }));
}
