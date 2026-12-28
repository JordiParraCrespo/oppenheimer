import { describe, expect, it } from 'vitest';
import { agentsBeside, windowAgent } from '../session-windows';

describe('windowAgent', () => {
  // The tab says which agent runs in a window. The regression: a shell tab
  // titled as an agent, or a second Codex titled "Terminal 2".
  it('is the agent a window is named after, and none for a shell or an unknown name', () => {
    expect(windowAgent('codex')).toBe('codex');
    expect(windowAgent('claude-code')).toBe('claude-code');
    expect(windowAgent('shell')).toBeNull();
    expect(windowAgent('bash')).toBeNull();
  });
});

describe('agentsBeside', () => {
  // Which agents the side pane offers beside a session. The regression: a
  // second Codex in a Codex session, whose conversation the session's chat
  // and restart would then follow, or the blank terminal listed as an agent.
  it("leaves out the terminal, and the session's own agent when it is found by its folder", () => {
    const offered = ['claude-code', 'codex', 'shell'] as const;
    expect(agentsBeside('codex', offered)).toEqual(['claude-code']);
    expect(agentsBeside('claude-code', offered)).toEqual(['claude-code', 'codex']);
  });
});
