import type { AutomationAgentId } from '@oppenheimer/frontend-consumer';
import { CODING_AGENTS } from '@oppenheimer/shared/agents';
import { isAutomationAgent } from '../../lib/automation-draft';

/** The models an agent runs on a host; none for one no host runs. */
export function agentModels(agent: AutomationAgentId) {
  return isAutomationAgent(agent) ? CODING_AGENTS[agent].models : [];
}
