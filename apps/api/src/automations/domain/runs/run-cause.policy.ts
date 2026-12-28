import type { RunCauseSummary } from './automation-run.entity';

/**
 * What a stored run says started it, read back from its `causeSummary`
 * column. The column only promises an object (`{}` by default), not its
 * fields, so a field that is not a non-empty string is left out, and a run
 * with no words reads as a manual "Run" rather than failing the runs list.
 * Anything that is not an object reads as `{}`.
 */
export function persistedCauseSummaryOf(value: unknown): RunCauseSummary {
  const summary: Record<string, unknown> =
    typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};
  return {
    label: nonEmpty(summary.label) ?? 'Run',
    text: nonEmpty(summary.text) ?? '',
    ref: nonEmpty(summary.ref),
    actor: nonEmpty(summary.actor),
    url: nonEmpty(summary.url),
    eventType: nonEmpty(summary.eventType) ?? 'manual',
  };
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}
