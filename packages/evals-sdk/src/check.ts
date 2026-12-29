/**
 * What a check says of a turn. `not_applicable` is a turn in which what the
 * check looks for never came up, so a count of the others is a count of
 * chances. `unsure` is a check that could not tell, and never counts as right.
 */
export type Answer = 'right' | 'wrong' | 'not_applicable' | 'unsure';

export interface Check {
  name: string;
  answer: Answer;
  /** What it saw, for whoever reads the run. */
  why?: string;
}

/** `right` when `ok`, else `wrong` with the reason. */
export function check(name: string, ok: boolean, why?: string): Check {
  return ok ? { name, answer: 'right' } : { name, answer: 'wrong', ...(why ? { why } : {}) };
}

/**
 * What the checks of one turn come to: wrong if any is, else unsure if any
 * is, else right if any is. No check that applied is `not_applicable`.
 */
export function answerOf(checks: readonly Check[]): Answer {
  for (const answer of ['wrong', 'unsure', 'right'] as const) {
    if (checks.some((each) => each.answer === answer)) return answer;
  }
  return 'not_applicable';
}

export interface Tally {
  right: number;
  wrong: number;
  unsure: number;
  notApplicable: number;
}

/** How many of each: over an eval's runs, or over turns that already happened. */
export function tally(answers: readonly Answer[]): Tally {
  const count = (wanted: Answer) => answers.filter((answer) => answer === wanted).length;
  return {
    right: count('right'),
    wrong: count('wrong'),
    unsure: count('unsure'),
    notApplicable: count('not_applicable'),
  };
}
