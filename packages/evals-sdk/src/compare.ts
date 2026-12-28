import type { Tally } from './check';
import type { EvalResult } from './run-eval';
import { caseVerdicts, type PassRule, type Verdict } from './verdict';

export interface Comparison {
  /**
   * `improved`: right more often, and no case that passed stopped passing.
   * `unclear`: the runs that could not be read, or a case that applied under
   * only one of the two, would decide it. Never read `unclear` as a gain.
   */
  outcome: 'improved' | 'not_improved' | 'unclear';
  /** The cases that passed before and do not after. */
  worse: string[];
  cases: {
    caseId: string;
    before: { verdict: Verdict; tally: Tally };
    after: { verdict: Verdict; tally: Tally };
  }[];
}

/** The least and the most often a case could be right, its unsure runs read either way. */
function shareRight({ right, wrong, unsure }: Tally): { low: number; high: number } | null {
  const applied = right + wrong + unsure;
  return applied === 0 ? null : { low: right / applied, high: (right + unsure) / applied };
}

/** Whether `after` does better than `before` on the same cases, each case weighing the same. */
export function compare<T, N extends string>(
  result: EvalResult<T, N>,
  before: NoInfer<N>,
  after: NoInfer<N>,
  rule: PassRule = 'most',
): Comparison {
  for (const variant of [before, after]) {
    if (!result.variants.includes(variant))
      throw new Error(`The eval ran no variant "${variant}".`);
  }
  const was = caseVerdicts(result, before, rule);
  const now = caseVerdicts(result, after, rule);
  const cases = was.map((old, at) => {
    const { caseId, ...rest } = old;
    const { verdict, tally } = now[at] as (typeof now)[number];
    return { caseId, before: rest, after: { verdict, tally } };
  });
  const worse = cases
    .filter((each) => each.before.verdict === 'pass' && each.after.verdict === 'fail')
    .map((each) => each.caseId);

  let least = 0;
  let most = 0;
  // Unread runs on either side may hide a case that passed and now fails.
  const passed = (verdict: Verdict) => verdict === 'pass' || verdict === 'unsure';
  const fails = (verdict: Verdict) => verdict === 'fail' || verdict === 'unsure';
  let undecided = cases.some((each) => passed(each.before.verdict) && fails(each.after.verdict));
  for (const each of cases) {
    const old = shareRight(each.before.tally);
    const fresh = shareRight(each.after.tally);
    if (!old && !fresh) continue;
    if (!old || !fresh) {
      undecided = true;
      continue;
    }
    least += fresh.low - old.high;
    most += fresh.high - old.low;
  }
  // Shares of thirds do not add up to exactly nothing.
  const NOTHING = 1e-9;
  if (worse.length > 0 || (most <= NOTHING && !undecided)) {
    return { outcome: 'not_improved', worse, cases };
  }
  return { outcome: least > NOTHING && !undecided ? 'improved' : 'unclear', worse, cases };
}
