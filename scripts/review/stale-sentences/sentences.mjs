/**
 * What a file says to people, sentence by sentence: the comments and the
 * descriptions in its code, the paragraphs, items and rows of a document, the
 * messages of the copy. Read by line and never parsed, so that the whole
 * repository takes two seconds.
 */
import { isGenerated, isSample } from '../../../.agents/hooks/file-kinds.mjs';
import { isCopy, languageOf, messagesIn } from '../../practices/support/messages.mjs';

const CODE = /\.(ts|tsx|mts|mjs|cjs|js|go|astro)$/;
const DOCUMENT = /\.mdx?$/;
const SCRIPT = /(\.(sh|sql|ya?ml)|(^|\/)(\.env\.example|Makefile))$/;

/** Records of how things were, what a test or an eval reads, and links to files that are read. */
const LEFT_OUT = [
  /(^|\/)(testdata|migrations)\//,
  /^\.agents\/routines\/evals\//,
  /^product\/(archive|research)\//,
  /^product\/decisions\.md$/,
  /^(\.changeset|\.claude)\//,
  /(^|\/)(CHANGELOG|CLAUDE)\.md$/,
];

/** The gallery of the design system: a sample whose sentences are for people. */
const GALLERY = 'apps/web-showcase/';

export const isCode = (path) => CODE.test(path);
const isEnglish = (path) => isCopy(path) && languageOf(path) === 'en';

export const isRead = (path) =>
  (isCode(path) || DOCUMENT.test(path) || SCRIPT.test(path) || isEnglish(path)) &&
  !isGenerated(path) &&
  (!isSample(path) || path.startsWith(GALLERY)) &&
  !LEFT_OUT.some((pattern) => pattern.test(path));

/** Each sentence of a file, as `{ text, line, end, block }`: the lines it stands on, and the block it is part of. */
export function sentencesIn(path, text) {
  return blocksIn(path, text).flatMap((block) =>
    sentencesOf(block.lines).map((sentence) => ({ ...sentence, block })),
  );
}

/**
 * The runs of lines that belong together, as `{ kind, lines: [{ line, text }] }`.
 * The kinds are `comment` (`isDoc` over a declaration, `isTrailing` after code),
 * `description` (a string in the code), `text`, and `list`: what the rows of a
 * table or the items of a list lead with, all together.
 */
export function blocksIn(path, text) {
  if (isCopy(path)) return messagesOf(path, text);
  const lines = text.split('\n');
  if (DOCUMENT.test(path)) return [...paragraphsIn(lines), ...listsIn(lines)];
  if (SCRIPT.test(path)) return hashCommentsIn(lines);
  const { comments, code } = commentsIn(lines, { isGo: path.endsWith('.go') });
  return [...comments, ...descriptionsIn(code)];
}

const messagesOf = (path, text) =>
  messagesIn({ path, text })
    .filter((message) => isProse(message.text))
    .map((message) => ({ kind: 'text', lines: [{ line: message.line, text: message.text }] }));

/** Not the dot of `1. The first item`. */
const SENTENCE_END = /(?<=[.!?…]["'”’)`*_\]]{0,3})(?<!^\d+\.)\s+(?=["'“‘`*(_[]{0,3}[A-Z\d…`])/;
const STARTS_AN_ITEM = /^\s*(?:>\s*)?(?:(?:[-*+]|\d+\.)\s+|\*\*)|^\s*@\w+/;

function sentencesOf(lines) {
  return paragraphsOf(lines).flatMap((paragraph) => {
    const starts = [];
    let text = '';
    for (const { line, text: words } of paragraph) {
      if (text) text += ' ';
      starts.push({ line, at: text.length });
      text += words
        .replace(/^\s*>\s?/, '')
        .trim()
        .replace(/\s+/g, ' ');
    }
    const lineAt = (offset) => starts.findLast(({ at }) => at <= offset).line;
    let read = 0;
    return text.split(SENTENCE_END).map((sentence) => {
      const from = text.indexOf(sentence, read);
      read = from + sentence.length;
      return { text: sentence, line: lineAt(from), end: lineAt(Math.max(from, read - 1)) };
    });
  });
}

/** The lines between blank ones, each item of a list on its own. */
function paragraphsOf(lines) {
  const paragraphs = [];
  let isOpen = false;
  for (const entry of lines) {
    const isBlank = entry.text.trim() === '';
    if (isBlank || STARTS_AN_ITEM.test(entry.text)) isOpen = false;
    if (isBlank) continue;
    if (isOpen) paragraphs.at(-1).push(entry);
    else paragraphs.push([entry]);
    isOpen = true;
  }
  return paragraphs;
}

const isLineComment = (line) => /^\s*\/\//.test(line);
const opensComment = (line) => /^\s*\{?\/\*/.test(line);
const withoutMarks = (line) =>
  line
    .replace(/^\s*(?:\{?\/\*+|\/\/+|\*(?!\/)|)/, '')
    .replace(/\*+\/\}?\s*$/, '')
    .trimEnd();

/** The comments of a file, and its code: the same lines, the comments blank. */
export function commentsIn(lines, { isGo = false } = {}) {
  const comments = [];
  const code = [...lines];
  let i = 0;
  while (i < lines.length) {
    const last = lastLineOfComment(lines, i);
    if (last === null) {
      const trailing = /(?:^|\s)\/\/ (.*)$/.exec(lines[i]);
      if (trailing) {
        const said = [{ line: i + 1, text: trailing[1] }];
        comments.push({ kind: 'comment', isTrailing: true, lines: said });
        code[i] = lines[i].slice(0, trailing.index);
      }
      i += 1;
      continue;
    }
    const said = lines
      .slice(i, last + 1)
      .map((line, at) => ({ line: i + at + 1, text: withoutMarks(line) }));
    comments.push({ kind: 'comment', isDoc: isGo || /^\s*\/\*\*/.test(lines[i]), lines: said });
    code.fill('', i, last + 1);
    i = last + 1;
  }
  return { comments, code };
}

/** Where the comment that starts on a line ends; null when the line starts none. */
function lastLineOfComment(lines, start) {
  const isRun = isLineComment(lines[start]);
  if (!isRun && !opensComment(lines[start])) return null;
  const goesOn = isRun
    ? (i) => isLineComment(lines[i + 1] ?? '')
    : (i) => i + 1 < lines.length && !lines[i].includes('*/');
  let last = start;
  while (goesOn(last)) last += 1;
  return last;
}

const STRING = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
const SHORTEST_DESCRIPTION = 20;

/** The strings of the code that say something, the pieces that `+` joins as one. */
function descriptionsIn(code) {
  const text = code.join('\n');
  const strings = [];
  let line = 1;
  let read = 0;
  for (const match of text.matchAll(STRING)) {
    const between = text.slice(read, match.index);
    line += between.split('\n').length - 1;
    const said = match[1] ?? match[2] ?? match[3];
    const lines = said.split('\n').map((words, i) => ({ line: line + i, text: words }));
    if (strings.length > 0 && /^\s*\+\s*$/.test(between)) strings.at(-1).push(...lines);
    else strings.push(lines);
    line += lines.length - 1;
    read = match.index + match[0].length;
  }
  return strings
    .filter((lines) => isProse(lines.map((entry) => entry.text).join(' ')))
    .map((lines) => ({ kind: 'description', lines }));
}

const PLAIN_WORD = /^[(“"'`*]*[A-Za-z’']+[)”"'`*.,:;!?]*$/;
const JOINING_WORD =
  /\b(the|an?|of|to|is|are|in|and|for|it|not|no|with|when|by|on|that|or|from|until|its|one|as)\b/;
const SQL = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER)\b/;

/** Whether a string is a sentence, and not a class list, a query or a path. */
export function isProse(text) {
  if (text.length < SHORTEST_DESCRIPTION || SQL.test(text) || !JOINING_WORD.test(text))
    return false;
  const words = text.split(/\s+/).filter(Boolean);
  return (
    words.length >= 4 && words.filter((word) => PLAIN_WORD.test(word)).length >= words.length * 0.6
  );
}

const FENCE = /^\s*(?:```|~~~)\s*(\w*)/;
const HEADING = /^#+\s+/;
const isRow = (line) => /^\s*\|/.test(line);
const isRule = (line) => /^\s*\|[\s:|-]*$/.test(line);

/** Every paragraph, item, heading and row; of what stands in a fence, only what is no code. */
function paragraphsIn(lines) {
  const blocks = [];
  let open = null;
  let fence = null;
  const add = (line, text, more) => blocks.push({ kind: 'text', lines: [{ line, text }], ...more });
  lines.forEach((line, i) => {
    const mark = FENCE.exec(line);
    if (mark) fence = fence === null ? mark[1] : null;
    const isPlain = fence === null && !mark && line.trim() !== '';
    if (isPlain && !HEADING.test(line) && !isRow(line) && !STARTS_AN_ITEM.test(line) && open) {
      open.lines.push({ line: i + 1, text: line });
      return;
    }
    open = null;
    if (fence !== null && !mark && (fence === '' || fence === 'text'))
      add(i + 1, line, { isFenced: true });
    if (!isPlain || isRule(line)) return;
    add(i + 1, line.replace(HEADING, ''));
    if (!HEADING.test(line) && !isRow(line)) open = blocks.at(-1);
  });
  return blocks;
}

/** A row's first cell, or the bold words or the code an item opens with. */
const LEAD = /^\s*(?:\|\s*([^|]+)\||[-*+]\s+((?:\*\*|`)[^*`]+(?:\*\*|`)))/;
const SHORTEST_LIST = 3;

/** What a table's rows, or a list's items, lead with: the list a document keeps by hand. */
function listsIn(lines) {
  const lists = [];
  let leads = [];
  const close = () => {
    const text = leads.map((lead) => lead.text).join(' · ');
    if (leads.length >= SHORTEST_LIST)
      lists.push({ kind: 'list', lines: [{ line: leads[0].line, text }] });
    leads = [];
  };
  lines.forEach((line, i) => {
    const [, cell, term] = (!isRule(line) && LEAD.exec(line)) || [];
    if (cell ?? term) leads.push({ line: i + 1, text: (cell ?? term).trim() });
    const isBetweenItems = line.trim() === '' && /^\s*[-*+|]/.test(lines[i + 1] ?? '');
    if (HEADING.test(line) || (line.trim() === '' && !isBetweenItems)) close();
  });
  close();
  return lists;
}

/** The comments of a script, a configuration or a query. */
function hashCommentsIn(lines) {
  const blocks = [];
  lines.forEach((line, i) => {
    const [, said] = /^\s*(?:#+|--)(?!!) ?(.*)$/.exec(line) ?? [];
    if (!said) return;
    const isNext = blocks.at(-1)?.lines.at(-1).line === i;
    if (isNext) blocks.at(-1).lines.push({ line: i + 1, text: said });
    else blocks.push({ kind: 'comment', lines: [{ line: i + 1, text: said }] });
  });
  return blocks;
}
