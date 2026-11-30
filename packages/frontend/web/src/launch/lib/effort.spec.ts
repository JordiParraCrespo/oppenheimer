import { describe, expect, it } from 'vitest';
import { effortChoiceFor } from './effort';

/**
 * The effort slider New session and Start session draw: the model's own
 * levels, a pick kept only where the model has it. What breaks this: a level
 * invented for a model that lacks it, or a default sent as if picked.
 */
describe('effort choice', () => {
  it('draws the effort slider over the model’s own levels, starting on its default', () => {
    expect(effortChoiceFor('claude-code', 'claude-opus-5-5', undefined)).toEqual({
      levels: ['low', 'medium', 'high', 'xhigh', 'max'],
      value: 'medium',
      chosen: false,
    });
    expect(effortChoiceFor('codex', null, undefined)?.value).toBe('low');
    // Haiku under Claude Code takes no effort, and the blank terminal none.
    expect(effortChoiceFor('claude-code', 'claude-haiku-4-5', 'high')).toBeNull();
    expect(effortChoiceFor('shell', null, 'high')).toBeNull();
  });

  it('keeps a pick the model offers; one it lacks shows the default and sends nothing', () => {
    expect(effortChoiceFor('codex', 'gpt-5.6-sol', 'ultra')).toMatchObject({
      value: 'ultra',
      chosen: true,
    });
    // Luna has no `ultra`: no level is invented for it, the CLI runs its own.
    expect(effortChoiceFor('codex', 'gpt-5.6-luna', 'ultra')).toMatchObject({
      value: 'medium',
      chosen: false,
    });
    expect(effortChoiceFor('claude-code', null, 'minimal')).toMatchObject({
      value: 'medium',
      chosen: false,
    });
  });
});
