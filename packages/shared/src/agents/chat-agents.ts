import { type CodingAgentId, isCodingAgentId } from './catalog.js';

/**
 * The agents whose conversation the runner reads for the chat view, each a
 * line of `agentReaders` in `apps/runner/internal/sessions/adapters/transcript`.
 */
const CHAT_AGENT_IDS: ReadonlySet<CodingAgentId> = new Set([
  'claude-code',
  'codex',
  'opencode',
  'grok',
  'qwen',
  'antigravity',
  'zcode',
  'hermes',
]);

/** Whether a session of `agent` has a chat beside its terminal, on a current runner. */
export function hasChatOf(agent: string): boolean {
  return isCodingAgentId(agent) && CHAT_AGENT_IDS.has(agent);
}
