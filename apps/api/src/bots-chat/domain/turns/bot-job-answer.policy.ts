/**
 * How a job's answer is read (the skill review, the curator): a model asked
 * for JSON may answer it bare, inside a fence (whose body can hold a fence of
 * its own), or after a line of thought. Read whole, then between the first
 * fence and the last, then from the first brace to the last; the first that
 * parses to an object is the answer.
 */
export function jobAnswerObject(answer: string): Record<string, unknown> | null {
  const whole = answer.trim();
  const candidates = [whole];
  const open = /```(?:json)?[^\S\n]*\n?/.exec(whole);
  const close = whole.lastIndexOf('```');
  if (open && close > open.index) candidates.push(whole.slice(open.index + open[0].length, close));
  const first = whole.indexOf('{');
  const last = whole.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(whole.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate.trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // The next candidate.
    }
  }
  return null;
}

/** What is inside `answer` when all of it is one fenced block, or nothing: a reader of JSON tries it after the whole. */
export function fencedAnswer(answer: string): string | undefined {
  return /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(answer.trim())?.[1];
}

/** Text a job writes, as Postgres keeps it: no NUL, which it refuses. */
export function storableText(text: string): string {
  return text.replaceAll('\u0000', '');
}
