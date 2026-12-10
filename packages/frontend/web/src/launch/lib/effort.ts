import type { EffortStop } from '@oppenheimer/design-system-web';
import { type CodingAgentId, effortFor, type SessionEffort } from '@oppenheimer/shared/agents';

/**
 * What the effort slider draws for a draft, and whether it is sent.
 *
 * `levels` are the model's, in its own order. `value` is the pick for this
 * agent when the model offers it, and `chosen` says it is sent. Otherwise —
 * nothing picked, or a pick this model does not have (`ultra` on Sol, then a
 * switch to Luna) — the knob shows the model's own default and nothing is
 * sent: the CLI runs as it would unasked, and the pick stays as it was for a
 * model that has it. Null when the model takes no effort, and the slider is
 * hidden.
 */
export interface EffortChoice {
  levels: readonly SessionEffort[];
  value: SessionEffort;
  chosen: boolean;
}

export function effortChoiceFor(
  agent: CodingAgentId,
  model: string | null,
  picked: string | undefined,
): EffortChoice | null {
  const effort = effortFor(agent, model);
  if (!effort) return null;
  const offered = effort.levels.find((level) => level === picked);
  return offered
    ? { levels: effort.levels, value: offered, chosen: true }
    : { levels: effort.levels, value: effort.default, chosen: false };
}

/** The slider's stops for a model's levels, in its order, each with its words. */
export function toEffortStops(
  levels: readonly SessionEffort[],
  labels: Record<SessionEffort, string>,
): EffortStop<SessionEffort>[] {
  return levels.map((level) => ({ value: level, label: labels[level] }));
}
