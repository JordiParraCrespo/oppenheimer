import { CODING_AGENTS, type CodingAgentId, isCodingAgentId } from '@oppenheimer/shared/agents';

/**
 * The agent a session window runs, read off its name: the runner names a
 * window opened for an agent after the agent's catalog id, and a plain shell
 * `shell`. Anything else (an older runner's name, a window renamed on the
 * host) is a shell too.
 */
export function windowAgent(name: string): Exclude<CodingAgentId, 'shell'> | null {
  if (!isCodingAgentId(name) || name === 'shell') return null;
  return name;
}

/**
 * The agents that may start beside a session whose own agent is
 * `sessionAgent`, out of `offered`: never the blank terminal (that is
 * Terminal), and the session's own agent only when its CLI takes the id of
 * the conversation it starts (Claude Code's `--session-id`). One that does
 * not is found by its folder, so a second copy in the same worktree would be
 * read, and resumed, as the session's; the runner refuses it as well.
 */
export function agentsBeside(
  sessionAgent: string,
  offered: readonly CodingAgentId[],
): Exclude<CodingAgentId, 'shell'>[] {
  return offered.filter(
    (agent): agent is Exclude<CodingAgentId, 'shell'> =>
      agent !== 'shell' &&
      (agent !== sessionAgent || Boolean(CODING_AGENTS[agent].launch.conversation?.create)),
  );
}
