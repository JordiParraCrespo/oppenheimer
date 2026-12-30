import { type CodingAgentId, isCodingAgentId } from './catalog.js';

/**
 * The agents whose conversation the runner reads for the chat view, each a
 * line of `agentReaders` in `apps/runner/internal/sessions/adapters/transcript`.
 */
const CHAT_AGENT_IDS = [
  'claude-code',
  'codex',
  'opencode',
  'grok',
  'qwen',
  'antigravity',
  'zcode',
  'hermes',
] as const satisfies readonly CodingAgentId[];

export type ChatAgentId = (typeof CHAT_AGENT_IDS)[number];

/** Whether a session of `agent` has a chat beside its terminal, on a current runner. */
export function hasChatOf(agent: string): agent is ChatAgentId {
  return isCodingAgentId(agent) && CHAT_AGENT_IDS.some((id) => id === agent);
}
