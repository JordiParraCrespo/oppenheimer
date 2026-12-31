import { type Answer, answerOf, type Check } from './check';
import { pool } from './pool';

export interface Run<T> {
  caseId: string;
  variant: string;
  /** Which of the case's runs under this variant, from 0. */
  index: number;
  /** Absent when the turn failed. */
  turn?: T;
  checks: Check[];
  answer: Answer;
}

export interface EvalResult<T, N extends string = string> {
  caseIds: string[];
  variants: N[];
  /** By case, then variant, then run. */
  runs: Run<T>[];
}

export interface EvalSpec<C extends { id: string }, V, T, N extends string = string> {
  cases: readonly C[];
  /** What is tried on every case, by name: a prompt before and after, two skills, two models. */
  variants: Readonly<Record<N, V>>;
  /** How many times each case runs under each variant. */
  runs: number;
  /** How many turns at once; 4 unless said. */
  parallel?: number;
  /** Has the model act on the case. Throw when the turn did not happen: that run proves nothing. */
  turn(item: C, variant: V, index: number): Promise<T>;
  /** Reads what it did. `index` is which of the case's runs it was, from 0, for a grade that needs its siblings' runs. */
  grade(turn: T, item: C, variant: V, index: number): Check[] | Promise<Check[]>;
  /** Called with each run as it ends, in the order they end. */
  onRun?(run: Run<T>): void;
}

const unsure = (name: string, error: unknown): Check => ({
  name,
  answer: 'unsure',
  why: error instanceof Error ? error.message : String(error),
});

/**
 * Runs every case under every variant and grades each turn. A turn or a check
 * that throws leaves its run `unsure`; the rest go on.
 */
export async function runEval<C extends { id: string }, V, T, N extends string>(
  spec: EvalSpec<C, V, T, N>,
): Promise<EvalResult<T, N>> {
  const caseIds = spec.cases.map((item) => item.id);
  const variants = Object.keys(spec.variants) as N[];
  if (caseIds.length === 0 || variants.length === 0)
    throw new Error('An eval needs a case and a variant.');
  if (new Set(caseIds).size !== caseIds.length) throw new Error('Two cases have the same id.');
  if (!Number.isInteger(spec.runs) || spec.runs < 1) {
    throw new Error(`An eval runs each case at least once, not ${spec.runs} times.`);
  }

  const jobs = spec.cases.flatMap((item) =>
    variants.flatMap((variant) =>
      Array.from({ length: spec.runs }, (_, index) => ({ item, variant, index })),
    ),
  );
  const runOne = async ({ item, variant, index }: (typeof jobs)[number]): Promise<Run<T>> => {
    const about = { caseId: item.id, variant, index };
    let turn: T;
    try {
      turn = await spec.turn(item, spec.variants[variant], index);
    } catch (error) {
      const checks = [unsure('turn', error)];
      return { ...about, checks, answer: answerOf(checks) };
    }
    let checks: Check[];
    try {
      checks = await spec.grade(turn, item, spec.variants[variant], index);
    } catch (error) {
      checks = [unsure('grade', error)];
    }
    return { ...about, turn, checks, answer: answerOf(checks) };
  };
  const runs = await pool(jobs, spec.parallel ?? 4, async (job) => {
    const run = await runOne(job);
    spec.onRun?.(run);
    return run;
  });
  return { caseIds, variants, runs };
}
