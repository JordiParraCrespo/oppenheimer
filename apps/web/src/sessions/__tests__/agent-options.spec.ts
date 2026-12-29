import { describe, expect, it } from 'vitest';
import { toEngineAgents } from '../lib/session-options';

/**
 * The engine button offers every catalog entry, but a host's cloud runs only
 * the agents that have one of their own there.
 */
describe('agent options', () => {
  it('offers Claude Code, Codex and Antigravity alone in a host’s cloud, and every agent elsewhere', () => {
    const cursor = { id: 'cursor', label: 'Cursor', models: [] } as Parameters<
      typeof toEngineAgents
    >[1];

    expect(
      toEngineAgents(true, cursor)
        .map((option) => option.id)
        .sort(),
    ).toEqual(['antigravity', 'claude-code', 'codex']);
    const elsewhere = toEngineAgents(false, cursor).map((option) => option.id);
    expect(elsewhere).toContain('codex');
    expect(elsewhere.at(-1)).toBe('cursor');
  });
});
