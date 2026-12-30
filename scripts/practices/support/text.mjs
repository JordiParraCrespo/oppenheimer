/** A text for a list: one line of it, cut after `longest` characters. */
export function shortened(text, longest) {
  const line = text.trim().replace(/\s+/g, ' ');
  // A cut by `slice` of the string could leave half an emoji.
  const characters = Array.from(line);
  return characters.length > longest ? `${characters.slice(0, longest).join('')}…` : line;
}

/** A line without what a formatter decides: its spaces, quotes, commas and semicolons. */
export const bareOf = (line) => line.replace(/[\s'"`,;]/g, '');

const COMMENT = /\/\/.*|\/\*[\s\S]*?\*\//g;
/** Code without what is said about it. */
export const withoutComments = (text) => text.replace(COMMENT, '');

/** `1 file` and `2 files`. */
export const counted = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** A word of a command, in quotes where a shell would take part of it for something else. */
export const inShell = (word) =>
  /^[\w./-]+$/.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;
