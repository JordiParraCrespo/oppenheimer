import { type Tally, tally } from './check';
import type { EvalResult, Run } from './run-eval';

/** How many of a case's runs must be right: more than half, or every one. */
export type PassRule = 'most' | 'all';

/** `unsure` when the runs that could not be read would decide it. */
export type Verdict = 'pass' | 'fail' | 'unsure' | 'not_applicable';

export interface CaseVerdict {
  caseId: string;
  verdict: Verdict;
  tally: Tally;
}

/** A case's verdict over the runs in which it applied. */
export function verdictOf(counts: Tally, rule: PassRule = 'most'): Verdict {
  const applied = counts.right + counts.wrong + counts.unsure;
  if (applied === 0) return 'not_applicable';
  const needed = rule === 'all' ? applied : Math.floor(applied / 2) + 1;
  if (counts.right >= needed) return 'pass';
  return counts.right + counts.unsure >= needed ? 'unsure' : 'fail';
}

export function runsOf<T, N extends string>(
  result: EvalResult<T, N>,
  caseId: string,
  variant: N,
): Run<T>[] {
  return result.runs.filter((run) => run.caseId === caseId && run.variant === variant);
}

/** Each case's verdict under one variant, in the cases' order. */
export function caseVerdicts<T, N extends string>(
  result: EvalResult<T, N>,
  variant: N,
  rule: PassRule = 'most',
): CaseVerdict[] {
  return result.caseIds.map((caseId) => {
    const counts = tally(runsOf(result, caseId, variant).map((run) => run.answer));
    return { caseId, verdict: verdictOf(counts, rule), tally: counts };
  });
}

/** The eval's: a failed case fails it, an unsure one leaves it unsure, and with no case that applied nothing was shown. */
export function overallVerdict(cases: readonly CaseVerdict[]): Verdict {
  for (const verdict of ['fail', 'unsure', 'pass'] as const) {
    if (cases.some((each) => each.verdict === verdict)) return verdict;
  }
  return 'not_applicable';
}
