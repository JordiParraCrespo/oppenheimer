import type { AgentOption } from '@oppenheimer/design-system-web';
import { agentTakesTask, CODING_AGENT_IDS, CODING_AGENTS } from '@oppenheimer/shared/agents';

/**
 * The agents a task can start, and their models, from the shared catalog, as
 * the engine button's panes.
 */
export function toAgentOptions(): AgentOption[] {
  return CODING_AGENT_IDS.filter(agentTakesTask).map((id) => ({
    id,
    label: CODING_AGENTS[id].label,
    models: CODING_AGENTS[id].models.map((model) => ({
      value: model.id,
      label: model.label,
      legacy: model.legacy,
    })),
  }));
}
