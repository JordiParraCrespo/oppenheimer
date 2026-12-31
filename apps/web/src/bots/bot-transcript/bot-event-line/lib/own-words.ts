/** The most of your own words a line quotes: with more, a phone's three lines end before what happened. */
const OWN_WORDS_MAX = 80;

/** A goal's or a loop's words as a line quotes them: on one line, and cut where they are long. */
export function ownWords(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > OWN_WORDS_MAX ? `${line.slice(0, OWN_WORDS_MAX - 1).trimEnd()}…` : line;
}
