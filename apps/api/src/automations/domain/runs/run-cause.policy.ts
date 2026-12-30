import { textOf } from '@oppenheimer/shared/json';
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
    label: textOf(summary.label) ?? 'Run',
    text: textOf(summary.text) ?? '',
    ref: textOf(summary.ref) ?? undefined,
    actor: textOf(summary.actor) ?? undefined,
    url: textOf(summary.url) ?? undefined,
    eventType: textOf(summary.eventType) ?? 'manual',
  };
}
