import type { Answer } from '../check';
import { type Comparison, compare } from '../compare';
import type { JudgeProof } from '../judge';
import { type EvalSpec, type Run, runEval } from '../run-eval';
import {
  type CaseVerdict,
  caseVerdicts,
  overallVerdict,
  type PassRule,
  runsOf,
  type Verdict,
} from '../verdict';
import { arg, type EvalFlags, refuseOtherFlags } from './flags';
import { writeReport } from './report';

export interface EvalCommand<C extends { id: string }, V, T, N extends string>
  extends Omit<EvalSpec<C, V, T, N>, 'runs' | 'onRun'> {
  /** The eval's folder: its report goes to `reports/` in it. */
  dir: string;
  /** What ran it, printed and kept in the report: the model, the engine. */
  about: Record<string, string>;
  /** Runs of each case unless `--runs` says; 3 unless this does. */
  runs?: number;
  pass?: PassRule;
  /** The eval's own flags. With them, anything but these, `--case` and `--runs` is refused. */
  flags?: EvalFlags;
  /** Whether `--case <name>` asks for this case; its id does unless this says. */
  isCalled?(item: C, name: string): boolean;
  /** Has the judge read known examples first; one misread and no case runs. */
  prove?: () => Promise<JudgeProof<unknown, unknown>>;
  /** Two of the variants to set against each other; the eval's own verdict is then `after`'s. */
  compare?: { before: NoInfer<N>; after: NoInfer<N> };
  /** What a case's line says of its runs beside how many were right, and the totals' line of all of them. */
  summary?(runs: Run<T>[]): string;
  /** What a run's line shows of its turn. */
  show?(turn: T, item: C): string;
}

const MARK: Record<Answer, string> = {
  right: 'ok',
  wrong: 'NO',
  unsure: '??',
  not_applicable: '--',
};
const WORD: Record<Verdict, string> = {
  pass: 'pass',
  fail: 'FAIL',
  unsure: 'unsure',
  not_applicable: 'n/a',
};

/** 0 when it passed, 1 when it failed, 2 when it showed nothing either way. */
export function exitCodeOf(verdict: Verdict, comparison?: Comparison): 0 | 1 | 2 {
  if (verdict === 'fail' || comparison?.outcome === 'not_improved') return 1;
  if (verdict !== 'pass' || comparison?.outcome === 'unclear') return 2;
  return 0;
}

/**
 * An eval as a command: `--case <id>` and `--runs <n>`, a line for each case
 * and run, a report, and the exit code. An eval that could not be run exits 2,
 * so nothing takes it for a pass.
 */
export async function evalCommand<C extends { id: string }, V, T, N extends string>(
  command: EvalCommand<C, V, T, N>,
): Promise<void> {
  // Until it ends: Node exits by itself, with 0, when a turn never settles.
  process.exitCode = 2;
  try {
    process.exitCode = await run(command);
  } catch (error) {
    console.error(error);
    process.exitCode = 2;
  }
}

async function run<C extends { id: string }, V, T, N extends string>(
  command: EvalCommand<C, V, T, N>,
): Promise<0 | 1 | 2> {
  if (command.flags) refuseOtherFlags({ ...command.flags, case: 'string', runs: 'string' });
  const only = arg('case');
  const runs = Number(arg('runs') ?? command.runs ?? 3);
  const isCalled = command.isCalled ?? ((item: C, name: string) => item.id === name);
  const cases = command.cases.filter((item) => !only || isCalled(item, only));
  if (cases.length === 0) throw new Error(only ? `No case "${only}".` : 'The eval has no cases.');

  if (command.prove) {
    const proof = await command.prove();
    for (const { input, want, got, why } of proof.misread) {
      const read = got === null ? 'could not tell' : `read ${JSON.stringify(got)}`;
      console.log(
        `judge: wanted ${JSON.stringify(want)}, ${read}${why ? ` (${why})` : ''}: ${JSON.stringify(input)}`,
      );
    }
    if (!proof.proven) {
      console.error(
        `The judge did not read ${proof.misread.length} of ${proof.read} examples right; no case was run.`,
      );
      return 2;
    }
    console.log(`judge: ${proof.read}/${proof.read} examples read right`);
  }

  const startedAt = new Date();
  const report = (data: object) =>
    writeReport(command.dir, { ...command.about, runs, ...data }, startedAt);
  // After each run, so that one that is stopped leaves what it paid for.
  const ended: Run<T>[] = [];
  const onRun = (run: Run<T>) => {
    ended.push(run);
    report({ verdict: 'unfinished', results: ended });
  };
  const result = await runEval({ ...command, cases, runs, onRun });
  const width = Math.max(...result.caseIds.map((id) => id.length));
  const verdicts = {} as Record<N, CaseVerdict[]>;
  for (const variant of result.variants) {
    verdicts[variant] = caseVerdicts(result, variant, command.pass);
    if (result.variants.length > 1) console.log(`\n${variant}`);
    for (const { caseId, verdict, tally } of verdicts[variant]) {
      const mine = runsOf(result, caseId, variant);
      const summary = command.summary?.(mine);
      console.log(
        `${WORD[verdict].padEnd(6)}  ${caseId.padEnd(width)}  ${tally.right}/${mine.length} right${summary ? `, ${summary}` : ''}`,
      );
      const item = cases.find((each) => each.id === caseId) as C;
      for (const each of mine) console.log(runLine(each, item, command.show));
    }
  }

  const { before, after } = command.compare ?? {};
  const comparison = before && after ? compare(result, before, after, command.pass) : undefined;
  const judged = after ? verdicts[after] : result.variants.flatMap((variant) => verdicts[variant]);
  const verdict = overallVerdict(judged);
  const right = judged.reduce((sum, each) => sum + each.tally.right, 0);
  const failed = judged.filter((each) => each.verdict === 'fail').length;
  const open = judged.filter((each) => each.verdict === 'unsure').length;
  const total = command.summary?.(result.runs.filter((each) => !after || each.variant === after));
  console.log(
    `\n${Object.values(command.about).join(', ')}: ${right}/${judged.length * runs} runs right; ${failed} of ${judged.length} cases failed${open ? `, ${open} could not be decided` : ''}.${total ? ` ${total}` : ''}`,
  );
  if (comparison) {
    const words = {
      improved: 'better than',
      not_improved: 'no better than',
      unclear: 'not shown to be better than',
    };
    console.log(
      `${after} is ${words[comparison.outcome]} ${before}${comparison.worse.length ? `; it now fails ${comparison.worse.join(', ')}` : ''}.`,
    );
  }
  console.log(`Report: ${report({ verdict, verdicts, comparison, results: result.runs })}`);
  return exitCodeOf(verdict, comparison);
}

function runLine<C, T>(run: Run<T>, item: C, show?: (turn: T, item: C) => string): string {
  const missed = run.checks
    .filter((each) => each.answer !== 'right')
    .map((each) => (each.why ? `${each.name}: ${each.why}` : each.name));
  const shown = run.turn === undefined ? '' : (show?.(run.turn, item) ?? '');
  return `      ${MARK[run.answer]}  ${[missed.join('; '), shown].filter(Boolean).join('  ')}`;
}
