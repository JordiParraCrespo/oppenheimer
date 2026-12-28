import { type CodingAgentId, defaultModelFor } from '@oppenheimer/shared/agents';

/**
 * The model the Agent pick opens on: the session's own where the pick opens
 * on the session's agent, else that agent's default; null for no agent.
 */
export function openingModel(
  agent: CodingAgentId | undefined,
  session: { agent: string; model: string | null },
): string | null {
  if (!agent) return null;
  const own = agent === session.agent ? session.model : null;
  return own ?? defaultModelFor(agent);
}
