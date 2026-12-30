/**
 * A remark that ends on a full stop, then one question of three words or more.
 * The word before the stop has four letters or more, so "e.g.", "vs." and
 * "Dr." end nothing.
 */
const REMARK_THEN_QUESTION =
  /^([^?]*[\p{L}\p{N}]{4}[.!])\s+([¿\p{Lu}][^?\s]*(?:\s+[^?\s]+){2,}\?)$/u;

/**
 * What an agent wrote before the question it ends on, apart from the question,
 * so the card can say the two in different ink. Where it is not plain where
 * the question starts, the text is the question whole.
 */
export function splitQuestion(text: string): { context: string | null; question: string } {
  const [, context, question] = REMARK_THEN_QUESTION.exec(text.trim()) ?? [];
  return context && question ? { context, question } : { context: null, question: text };
}

/** How Claude Code marks the option it would take, at the end of its label. */
const RECOMMENDED = /\s*\(recommended\)\s*$/i;

/** The same mark after any of several picks, which an answer holds joined by commas or semicolons. */
const RECOMMENDED_PICK = /\s*\(recommended\)(?=\s*(?:[,;]|$))/gi;

/** What was answered, as the record says it: each pick as its row on the card did. */
export const readAnswer = (answer: string) => answer.replace(RECOMMENDED_PICK, '') || answer;

/** An option's label without the agent's mark on it, and whether it had one. */
export function readOptionLabel(label: string): { label: string; recommended: boolean } {
  const bare = label.replace(RECOMMENDED, '');
  return bare && bare !== label
    ? { label: bare, recommended: true }
    : { label, recommended: false };
}
