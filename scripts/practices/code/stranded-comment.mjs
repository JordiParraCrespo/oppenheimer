/** A comment this branch put new code under, so it now sits on something it was not written for. */
import { isGo, isOurs, isSpec } from '../support/paths.mjs';
import { shortened } from '../support/text.mjs';

const MAX_QUOTED_CHARS = 80;

const isBlank = (line) => line.trim() === '';
const startsAComment = (line) => /^\s*(\/\/|\/\*)/.test(line);
const isModuleLine = (line) => /^(import\b|export (type )?[{*])/.test(line);
const count = (lines, wanted) => lines.filter((line) => line === wanted).length;

/** The line after the comment that starts at `start`: a block, or a run of `//` lines. */
function lineAfter(lines, start) {
  if (lines[start].trim().startsWith('/*')) {
    const last = lines.findIndex((line, i) => i >= start && line.includes('*/'));
    return last === -1 ? lines.length : last + 1;
  }
  const next = lines.findIndex((line, i) => i > start && !line.trim().startsWith('//'));
  return next === -1 ? lines.length : next;
}

/** Each comment on lines of its own, by its words. Of one that is said twice nothing tells which is which. */
function commentsOf(lines) {
  const comments = new Map();
  let start = lines.findIndex(startsAComment);
  while (start !== -1) {
    const next = lineAfter(lines, start);
    const words = lines.slice(start, next).join('\n').replace(/^\s+/gm, '');
    comments.set(words, comments.has(words) ? null : { start, next });
    start = lines.findIndex((line, i) => i >= next && startsAComment(line));
  }
  return comments;
}

/** The comment that opens a spec or a list of exports is about the file, whatever comes under it. */
const isAboutTheFile = (path, lines, start, described) =>
  isModuleLine(described) ||
  (isSpec(path) && !lines.slice(0, start).some((l) => /^(?!import|vi\.)\w/.test(l)));

/** The line of code now under a comment, when what it described stands further down, as it was. */
function strangerUnder(lines, words, next, described) {
  let at = next;
  while (at < lines.length && startsAComment(lines[at])) at = lineAfter(lines, at);
  const further = lines.findIndex((line, i) => i > at && line === described);
  if (further === -1 || isBlank(lines[at])) return null;
  // A plain comment may head a few lines, and any of them may come first; a decorator joins what is under it.
  const isTied = words.startsWith('/**') && !lines[at].trim().startsWith('@');
  return isTied || lines.slice(at, further).some(isBlank) ? at : null;
}

export default {
  rule: '.agents/rules/readable-code.md#Comments',
  fix: 'Put the comment back on what it describes. The new code gets one of its own only when it needs it.',
  reads: (path) => isOurs(path) || isGo(path),
  prepare: (tree) => ({ changed: new Set(tree.changed()), before: tree.before }),
  file({ path, lines, facts, hit }) {
    const old = facts.changed.has(path) ? facts.before(path)?.split('\n') : null;
    if (!old) return;
    const were = commentsOf(old);
    for (const [words, comment] of commentsOf(lines)) {
      const described = old[were.get(words)?.next];
      if (!comment || !described || isBlank(described) || startsAComment(described)) continue;
      if (isAboutTheFile(path, lines, comment.start, described)) continue;
      const at = strangerUnder(lines, words, comment.next, described);
      const isNew = at !== null && !old.includes(lines[at]);
      if (!isNew || count(lines, described) < count(old, described)) continue;
      const quoted = shortened(described, MAX_QUOTED_CHARS);
      hit(at + 1, `the comment above was written for \`${quoted}\``);
    }
  },
};
