import { type AutomationAgentId, isAutomationAgent } from '@oppenheimer/frontend-consumer';
import { CODING_AGENTS } from '@oppenheimer/shared/agents';

/** The models an agent runs on a host; none for one no host runs. */
export function agentModels(agent: AutomationAgentId) {
  return isAutomationAgent(agent) ? CODING_AGENTS[agent].models : [];
}
