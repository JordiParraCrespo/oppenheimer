import { pool } from './pool';

/** How much of an answer that is no label the report quotes. */
const UNREAD_ANSWER_MAX_CHARS = 80;

/** A judge's reading of one thing: `answer` is null when it cannot tell. */
export interface Judgement<A> {
  answer: A | null;
  why?: string;
}

/** Reads what code cannot, with whatever model the caller has. */
export type Judge<I, A> = (input: I) => Promise<Judgement<A>>;

/**
 * A judge that answers with one of `labels`. `ask` puts the question to a
 * model and returns its words; anything but a label alone is "cannot tell",
 * as is a call that fails.
 */
export function labelJudge<I, L extends string>(
  labels: readonly L[],
  ask: (input: I) => Promise<string>,
): Judge<I, L> {
  return async (input) => {
    let said: string;
    try {
      said = await ask(input);
    } catch (error) {
      return { answer: null, why: `the judge failed: ${String(error)}` };
    }
    const label = said.trim().replace(/^["'`*]+|["'`*.]+$/g, '');
    const answer = labels.find((each) => each === label);
    return answer === undefined
      ? {
          answer: null,
          why: `the judge gave no label: "${said.trim().slice(0, UNREAD_ANSWER_MAX_CHARS)}"`,
        }
      : { answer };
  };
}

export interface JudgeProof<I, A> {
  proven: boolean;
  read: number;
  misread: { input: I; want: A; got: A | null; why?: string }[];
}

/**
 * Has the judge read examples whose answers are known. One it misreads, or
 * none to read, and nothing it says of a case can be trusted.
 */
export async function proveJudge<I, A>(
  judge: Judge<I, A>,
  examples: readonly { input: I; want: A }[],
  { parallel = 4 }: { parallel?: number } = {},
): Promise<JudgeProof<I, A>> {
  const read = await pool(examples, parallel, async ({ input, want }) => {
    const { answer, why } = await judge(input);
    return { input, want, got: answer, ...(why ? { why } : {}) };
  });
  const misread = read.filter(({ want, got }) => got !== want);
  return { proven: read.length > 0 && misread.length === 0, read: read.length, misread };
}
