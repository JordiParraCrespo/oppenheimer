import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import { traceRuns } from '../../lib/explored-steps';
import { BotTraceRun } from './bot-trace-run';

/**
 * A run of the bot's tool calls, as the trace the Bots frame draws: a quiet
 * line per call in plain verbs, each opening to what it returned
 * (`BotTraceStep`), the calls made together folded into one
 * (`BotTraceRun`). Read-only calls fold apart from the rest, so any other
 * call ends their run. A call still running is not drawn here: the turn's
 * live line says what it is doing.
 */
export function BotTrace({
  steps,
  live = false,
}: {
  steps: readonly BotToolStep[];
  /** The turn is still running, so a call with no output yet is in flight. */
  live?: boolean;
}) {
  const runs = traceRuns(steps, live).map((run) => <BotTraceRun key={run.key} run={run} />);
  if (runs.length === 0) return null;
  return runs.length === 1 ? runs[0] : <div className="flex flex-col">{runs}</div>;
}
