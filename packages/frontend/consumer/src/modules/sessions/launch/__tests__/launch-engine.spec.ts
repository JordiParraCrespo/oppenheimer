import { defaultModelFor } from '@oppenheimer/shared/agents';
import { describe, expect, it } from 'vitest';
import { toLaunchInput } from '../launch-input';
import { engineForPlace } from '../session-draft';

/**
 * A launch follows what its agent and place can take: a blank terminal has no
 * model, no approvals and no effort, and a host's cloud runs only an agent
 * with a cloud of its own.
 */
describe('a launch’s engine', () => {
  it('keeps Claude Code or Codex in a host’s cloud, brings Claude Code for any other, and leaves the engine alone elsewhere', () => {
    const codex = { agent: 'codex' as const, model: 'gpt-6-astra' };
    const claude = { agent: 'claude-code' as const, model: 'claude-sonnet-5-5' };
    const grok = { agent: 'grok' as const, model: 'grok-4.6' };

    expect(engineForPlace({ where: 'cloud', cloudProvider: null }, grok)).toEqual({
      agent: 'claude-code',
      model: defaultModelFor('claude-code'),
    });
    // An agent whose own cloud a host starts keeps its model; a vendor's cloud and a host place keep theirs.
    expect(engineForPlace({ where: 'cloud', cloudProvider: null }, claude)).toBe(claude);
    expect(engineForPlace({ where: 'cloud', cloudProvider: null }, codex)).toBe(codex);
    expect(engineForPlace({ where: 'cloud', cloudProvider: 'cursor' }, grok)).toBe(grok);
    expect(engineForPlace({ where: 'worktree', cloudProvider: null }, grok)).toBe(grok);
  });

  it('sends only the controls the agent has, never a level left over from the last one', () => {
    const draft = {
      model: null,
      permission: 'full' as const,
      efforts: { 'claude-code': 'max' as const },
    };
    expect(toLaunchInput({ ...draft, agent: 'shell' })).toEqual({ model: null });
    expect(
      toLaunchInput({ ...draft, agent: 'opencode', model: 'anthropic/claude-opus-5-5' }),
    ).toEqual({
      model: 'anthropic/claude-opus-5-5',
      permission: 'full',
    });
    expect(toLaunchInput({ ...draft, agent: 'claude-code' })).toEqual({
      model: null,
      permission: 'full',
      effort: 'max',
    });
  });

  it('sends no effort when nobody moved the slider, so the CLI runs its own default', () => {
    expect(
      toLaunchInput({ agent: 'codex', model: 'gpt-5.6-sol', permission: 'ask', efforts: {} }),
    ).toEqual({ model: 'gpt-5.6-sol', permission: 'ask' });
  });
});
