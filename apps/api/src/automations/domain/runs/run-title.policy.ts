import type { RunReadModel } from '../automation-read.types';

/**
 * What a run is called: the name the agent gave its session, and until it
 * has one, the automation's name and what started it ("Nightly audit · manual run").
 */
export function runTitleOf(run: RunReadModel): string {
  if (run.sessionNamed && run.sessionName) return run.sessionName;
  const cause = run.cause === 'manual' ? 'manual run' : run.causeSummary.label.toLowerCase();
  return `${run.automationName} · ${cause}`;
}
