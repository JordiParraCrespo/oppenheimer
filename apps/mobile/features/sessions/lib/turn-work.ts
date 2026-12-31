import { type ChatTurn, workedMs } from '@oppenheimer/frontend-consumer';

/**
 * What a turn did between the prompt and its words, for the line that folds
 * it: the tool calls and thoughts (each a step), and how long it took, from
 * its first line to when it ended, less the time nobody worked. None when the turn only answered in words.
 */
export function workOf(turn: ChatTurn): { steps: number; ms: number | null } | null {
  const steps = turn.steps.filter(
    (step) => step.kind === 'tool' || step.kind === 'thinking',
  ).length;
  if (steps === 0) return null;
  return { steps, ms: workedMs(turn) };
}
