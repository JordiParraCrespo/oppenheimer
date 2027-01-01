/** A Go doc comment on the wrong thing: it begins with the name of another declaration of its file. */
import { isGo } from '../support/paths.mjs';

const DECLARED = /^(?:func(?: \([^)]*\))?|type|const|var) (\w+)/;
/** `writePrompt keeps …`: Go's doc comments say first what they are about. Without the verb it is prose. */
const SUBJECT = /^\/\/ (\w+) [a-z]+s\b/;

/** The first line of the comment that ends right above `at`, or `at` where there is none. */
function startOfComment(lines, at) {
  let start = at;
  while (lines[start - 1]?.startsWith('//')) start -= 1;
  return start;
}

export default {
  rule: '.agents/rules/go.md#Tooling',
  fix: 'Put the comment back on what it names; the new declaration goes above or below the two.',
  reads: isGo,
  file({ lines, hit }) {
    const names = lines.map((line) => line.match(DECLARED)?.[1]);
    names.forEach((name, at) => {
      if (!name) return;
      const start = startOfComment(lines, at);
      const subject = lines[start].match(SUBJECT)?.[1];
      if (!subject || subject === name || !names.includes(subject)) return;
      hit(start + 1, `the comment is about \`${subject}\` and sits on \`${name}\``);
    });
  },
};
