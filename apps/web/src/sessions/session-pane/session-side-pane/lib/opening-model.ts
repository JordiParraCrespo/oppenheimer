import type { CodingAgentId } from '@oppenheimer/shared/agents';
import { defaultModelFor } from '../../../lib/session-options';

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
