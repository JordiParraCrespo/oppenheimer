/**
 * What an agent wrote before the question it ends on, apart from the question,
 * so the card can say the two in different ink. A text that does not end on a
 * question, or is one alone, is the question whole.
 */
export function splitQuestion(text: string): { context: string | null; question: string } {
  const sentences = Array.from(
    new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text.trim()),
    ({ segment }) => segment,
  );
  const question = sentences.at(-1)?.trim() ?? '';
  const context = sentences.slice(0, -1).join('').trim();
  if (!context || !/[?？]$/.test(question)) return { context: null, question: text };
  return { context, question };
}

/** How Claude Code marks the option it would take, at the end of its label. */
const RECOMMENDED = /\s*\(recommended\)\s*$/i;

/** An option's label without the agent's mark on it, and whether it had one. */
export function readOptionLabel(label: string): { label: string; recommended: boolean } {
  const bare = label.replace(RECOMMENDED, '');
  return bare && bare !== label
    ? { label: bare, recommended: true }
    : { label, recommended: false };
}
