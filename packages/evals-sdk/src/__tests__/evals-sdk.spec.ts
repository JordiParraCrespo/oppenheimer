import { describe, expect, it } from 'vitest';
import {
  type Answer,
  caseVerdicts,
  compare,
  type EvalResult,
  labelJudge,
  overallVerdict,
  proveJudge,
  runEval,
  tally,
  verdictOf,
} from '../index';

/** A result with these answers, by variant and case. */
function resultOf(answers: Record<'before' | 'after', Record<string, Answer[]>>) {
  const caseIds = Object.keys(answers.before);
  const variants: ('before' | 'after')[] = ['before', 'after'];
  const runs = caseIds.flatMap((caseId) =>
    variants.flatMap((variant) =>
      (answers[variant][caseId] ?? []).map((answer, index) => ({
        caseId,
        variant,
        index,
        checks: [],
        answer,
      })),
    ),
  );
  return { caseIds, variants, runs } satisfies EvalResult<unknown, 'before' | 'after'>;
}

describe('runEval', () => {
  it('runs every case under every variant, and grades the turn that variant made', async () => {
    const result = await runEval({
      cases: [
        { id: 'a', want: 'A!' },
        { id: 'b', want: 'B!' },
      ],
      variants: { plain: '', loud: '!' },
      runs: 2,
      turn: async (item, end) => item.id.toUpperCase() + end,
      grade: (turn, item) => [{ name: 'says it', answer: turn === item.want ? 'right' : 'wrong' }],
    });
    expect(result.runs).toHaveLength(8);
    expect(overallVerdict(caseVerdicts(result, 'plain'))).toBe('fail');
    expect(overallVerdict(caseVerdicts(result, 'loud'))).toBe('pass');
  });

  it('tells the turn and its grade which of the runs they are', async () => {
    const result = await runEval({
      cases: [{ id: 'a' }],
      variants: { only: null },
      runs: 3,
      turn: async (_item, _variant, index) => index,
      grade: (turn, _item, _variant, index) => [
        { name: 'the same run', answer: turn === index ? 'right' : 'wrong' },
      ],
    });
    expect(result.runs.map((run) => [run.turn, run.index, run.answer])).toEqual([
      [0, 0, 'right'],
      [1, 1, 'right'],
      [2, 2, 'right'],
    ]);
  });

  it('never counts a turn or a check that failed as right, and lets the others run', async () => {
    const result = await runEval({
      cases: [{ id: 'signed-out' }, { id: 'judge-down' }, { id: 'fine' }],
      variants: { only: null },
      runs: 1,
      turn: async (item) => {
        if (item.id === 'signed-out') throw new Error('not signed in');
        return item.id;
      },
      grade: (turn) => {
        if (turn === 'judge-down') throw new Error('no judge');
        return [{ name: 'ran', answer: 'right' }];
      },
    });
    expect(result.runs.map((run) => [run.answer, run.checks[0]?.why])).toEqual([
      ['unsure', 'not signed in'],
      ['unsure', 'no judge'],
      ['right', undefined],
    ]);
    expect(overallVerdict(caseVerdicts(result, 'only'))).toBe('unsure');
  });

  it.each([0, 1.5, Number.NaN])(
    'refuses %s runs, which would pass with nothing run',
    async (runs) => {
      const spec = {
        cases: [{ id: 'a' }],
        variants: { only: null },
        runs,
        turn: async () => '',
        grade: () => [],
      };
      await expect(runEval(spec)).rejects.toThrow('at least once');
    },
  );
});

describe('verdictOf', () => {
  const counts = (...answers: Answer[]) => tally(answers);

  it('takes more than half, or every run, of those that applied', () => {
    expect(verdictOf(counts('right', 'right', 'wrong'))).toBe('pass');
    expect(verdictOf(counts('right', 'wrong'))).toBe('fail');
    expect(verdictOf(counts('right', 'right', 'wrong'), 'all')).toBe('fail');
    expect(verdictOf(counts('right', 'not_applicable', 'not_applicable'))).toBe('pass');
    expect(verdictOf(counts('not_applicable'))).toBe('not_applicable');
  });

  it('is unsure only when the unread runs would decide it', () => {
    expect(verdictOf(counts('right', 'unsure', 'wrong'))).toBe('unsure');
    expect(verdictOf(counts('right', 'right', 'unsure'))).toBe('pass');
    expect(verdictOf(counts('wrong', 'wrong', 'unsure'))).toBe('fail');
  });
});

describe('compare', () => {
  const R = 'right' as const;
  const W = 'wrong' as const;
  const U = 'unsure' as const;
  const N = 'not_applicable' as const;
  const outcome = (before: Record<string, Answer[]>, after: Record<string, Answer[]>) => {
    const { outcome, worse } = compare(resultOf({ before, after }), 'before', 'after');
    return worse.length ? { outcome, worse } : outcome;
  };

  it('is improved when the fix is right more often and the rest hold', () => {
    expect(outcome({ fix: [W, W, W], other: [R, R] }, { fix: [R, R, W], other: [R, R] })).toBe(
      'improved',
    );
  });

  it('is not improved by a tie, nor by a gain in one case that another gives back', () => {
    expect(outcome({ a: [R, W, W], b: [R, R, W] }, { a: [R, R, W], b: [R, W, W] })).toEqual({
      outcome: 'not_improved',
      worse: ['b'],
    });
    expect(outcome({ a: [R, W, W] }, { a: [W, R, W] })).toBe('not_improved');
  });

  it('is not improved when a case that passed now fails, whatever else it gains', () => {
    expect(
      outcome(
        { one: [W, W], two: [W, W], held: [R, R] },
        { one: [R, R], two: [R, R], held: [W, W] },
      ),
    ).toEqual({ outcome: 'not_improved', worse: ['held'] });
  });

  it('is unclear while the unread runs could change the answer', () => {
    expect(outcome({ fix: [W, W, W] }, { fix: [U, U, U] })).toBe('unclear');
    expect(outcome({ fix: [U, U, U] }, { fix: [R, R, R] })).toBe('unclear');
    expect(outcome({ fix: [W, W, W] }, { fix: [R, R, U] })).toBe('improved');
    expect(outcome({ fix: [N, N] }, { fix: [R, R] })).toBe('unclear');
    // `other` passed before if its unread run was right.
    expect(
      outcome({ fix: [W, W, W], other: [R, U, W] }, { fix: [R, R, R], other: [R, W, W] }),
    ).toBe('unclear');
  });
});

describe('judges', () => {
  const judge = labelJudge(['YES', 'NO'] as const, async (text: string) => {
    if (text === 'down') throw new Error('503');
    return text;
  });

  it('cannot tell from anything but a label alone', async () => {
    expect((await judge(' "YES". ')).answer).toBe('YES');
    expect((await judge('YES and NO')).answer).toBeNull();
    expect(await judge('down')).toEqual({ answer: null, why: 'the judge failed: Error: 503' });
  });

  it('is not proven by a misread example, one it could not read, or none', async () => {
    expect((await proveJudge(judge, [{ input: 'YES', want: 'YES' }])).proven).toBe(true);
    expect((await proveJudge(judge, [{ input: 'YES', want: 'NO' }])).misread).toEqual([
      { input: 'YES', want: 'NO', got: 'YES' },
    ]);
    expect((await proveJudge(judge, [{ input: 'down', want: 'NO' }])).proven).toBe(false);
    expect((await proveJudge(judge, [])).proven).toBe(false);
  });

  it.each([0, -1, 1.5, Number.NaN])(
    'proves nothing when told to read %s at once',
    async (parallel) => {
      const examples = [{ input: 'YES', want: 'NO' as const }];
      await expect(proveJudge(judge, examples, { parallel })).rejects.toThrow('at once');
    },
  );
});
